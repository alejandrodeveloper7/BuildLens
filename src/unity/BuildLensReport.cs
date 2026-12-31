// BuildLens report exporter (player report format 1, Addressables format 1). BuildLens script version 2.
//
// Put this file in any Editor folder of your Unity project (BuildLens can install it for you).
// - After every Player build it saves Unity's own BuildReport as a small JSON file in
//   %LOCALAPPDATA%\BuildLens\reports, where BuildLens picks it up: exact size of every asset
//   (including what Editor.log leaves "not itemized"), build steps and output files.
// - If the project uses Addressables, it also saves the Addressables build layout after every
//   Addressables build (groups, bundles, assets and their sizes). For that it turns on the
//   "Debug Build Layout" preference, which makes Addressables builds a little slower.
// It does not change the builds. Delete this file to stop it.
#if UNITY_EDITOR
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;
using UnityEngine;

namespace BuildLens
{
    public class BuildLensReport : IPostprocessBuildWithReport
    {
        public const int FormatVersion = 1;
        const int KeepFiles = 100;   // newest report files kept in the folder

        public int callbackOrder { get { return int.MaxValue; } }

        static Data pending;          // collected during the build, in case the final report is not available

        public void OnPostprocessBuild(BuildReport report)
        {
            // The report passed here is not final (result Unknown, times off), so the final one is read
            // once the build is over. Collect what we have now as a fallback.
            try { pending = Collect(report, false); }
            catch (Exception e) { Debug.LogWarning("[BuildLens] Could not read the build report: " + e.Message); return; }
            EditorApplication.delayCall -= Flush;
            EditorApplication.delayCall += Flush;
            EditorApplication.quitting -= Flush;
            EditorApplication.quitting += Flush;   // batch-mode builds can quit before delayCall runs
        }

        static void Flush()
        {
            EditorApplication.delayCall -= Flush;
            EditorApplication.quitting -= Flush;
            var data = pending;
            pending = null;
            if (data == null) return;
            try
            {
                var latest = LatestReport();
                if (latest != null && latest.summary.guid.ToString() == data.guid) data = Collect(latest, true);
                Write(data);
            }
            catch (Exception e) { Debug.LogWarning("[BuildLens] Could not save the build report: " + e.Message); }
        }

        /// BuildReport.GetLatestReport() (Unity 6), looked up at runtime so the file compiles on older versions.
        static BuildReport LatestReport()
        {
            var m = typeof(BuildReport).GetMethod("GetLatestReport", BindingFlags.Public | BindingFlags.Static);
            return m == null ? null : m.Invoke(null, null) as BuildReport;
        }

        static long Ms(DateTime t)
        {
            if (t.Year < 2000) return 0;
            var utc = t.Kind == DateTimeKind.Utc ? t : t.ToUniversalTime();
            return (long)(utc - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds;
        }

        static Data Collect(BuildReport r, bool final)
        {
            var s = r.summary;
            var d = new Data
            {
                unity = Application.unityVersion,
                projectPath = Path.GetDirectoryName(Application.dataPath),
                guid = s.guid.ToString(),
                platform = s.platform.ToString(),
                target = (int)s.platform,
                result = s.result.ToString(),
                outputPath = s.outputPath,
                startedAt = Ms(s.buildStartedAt),
                endedAt = Ms(s.buildEndedAt),
                totalTimeMs = (long)s.totalTime.TotalMilliseconds,
                totalSize = (long)s.totalSize,
                errors = s.totalErrors,
                warnings = s.totalWarnings,
                final = final,
            };

            var steps = new List<Step>();
            foreach (var st in r.steps) steps.Add(new Step { name = st.name, ms = (long)st.duration.TotalMilliseconds, depth = st.depth });
            d.steps = steps.ToArray();

            var files = new List<OutFile>();
            foreach (var f in r.GetFiles()) files.Add(new OutFile { path = f.path, role = f.role, size = (long)f.size });
            d.files = files.ToArray();

            // One entry per source asset, summed over every serialized file it was packed into.
            var byPath = new Dictionary<string, Asset>();
            var packed = new List<Packed>();
            foreach (var p in r.packedAssets)
            {
                long sum = 0;
                int objects = 0;
                foreach (var c in p.contents)
                {
                    var path = string.IsNullOrEmpty(c.sourceAssetPath) ? "(no source asset)" : c.sourceAssetPath;
                    Asset a;
                    if (!byPath.TryGetValue(path, out a)) byPath[path] = a = new Asset { path = path, type = c.type != null ? c.type.Name : "" };
                    a.size += (long)c.packedSize;
                    sum += (long)c.packedSize;
                    objects++;
                }
                packed.Add(new Packed { file = p.shortPath, size = sum + (long)p.overhead, overhead = (long)p.overhead, objects = objects });
            }
            d.assets = byPath.Values.OrderByDescending(a => a.size).ToArray();
            d.packed = packed.ToArray();
            return d;
        }

        static void Write(Data d)
        {
            var dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "BuildLens", "reports");
            Directory.CreateDirectory(dir);
            d.writtenAt = Ms(DateTime.UtcNow);
            var path = Path.Combine(dir, DateTime.UtcNow.ToString("yyyyMMdd-HHmmss") + "-" + d.guid + ".json");
            var tmp = path + ".tmp";
            File.WriteAllText(tmp, JsonUtility.ToJson(d));
            if (File.Exists(path)) File.Delete(path);
            File.Move(tmp, path);
            foreach (var old in new DirectoryInfo(dir).GetFiles("*.json").OrderByDescending(f => f.Name).Skip(KeepFiles))
            {
                try { old.Delete(); } catch (IOException) { }
            }
            Debug.Log("[BuildLens] Build report saved for BuildLens: " + path);
        }

        [Serializable] public class Data
        {
            public string format = "buildlens-report";
            public int version = FormatVersion;
            public string unity, projectPath, guid, platform, result, outputPath;
            public int target, errors, warnings;
            public long startedAt, endedAt, writtenAt, totalTimeMs, totalSize;
            public bool final;
            public Step[] steps;
            public OutFile[] files;
            public Asset[] assets;
            public Packed[] packed;
        }
        [Serializable] public class Step { public string name; public long ms; public int depth; }
        [Serializable] public class OutFile { public string path, role; public long size; }
        [Serializable] public class Asset { public string path, type; public long size; }
        [Serializable] public class Packed { public string file; public long size, overhead; public int objects; }
    }

    /// Addressables support without a compile-time reference: everything goes through reflection, so this
    /// file compiles in projects without the Addressables package (field names from the Addressables 1.21 / 2.x docs).
    [InitializeOnLoad]
    public static class BuildLensAddressables
    {
        public const int FormatVersion = 1;
        const string Asm = ", Unity.Addressables.Editor";
        static bool pending;
        static long startedAt;
        static object lastLayout;      // handed over by Addressables when it finishes the layout (no file read needed)
        static string lastLayoutPath;
        static DateTime lastLayoutAt;

        static BuildLensAddressables()
        {
            try
            {
                var bs = Type.GetType("UnityEditor.AddressableAssets.Build.BuildScript" + Asm);
                var field = bs == null ? null : bs.GetField("buildCompleted", BindingFlags.Public | BindingFlags.Static);
                if (field == null) return;   // no Addressables in this project
                var handler = Delegate.CreateDelegate(field.FieldType, typeof(BuildLensAddressables).GetMethod("OnBuilt", BindingFlags.NonPublic | BindingFlags.Static));
                var current = field.GetValue(null) as Delegate;
                if (current != null)
                    foreach (var d in current.GetInvocationList()) if (d.Method == handler.Method) return;   // already hooked
                field.SetValue(null, Delegate.Combine(current, handler));
                EnableLayout();
                HookLayoutCompleted();
            }
            catch (Exception e) { Debug.LogWarning("[BuildLens] Addressables hook failed: " + e.Message); }
        }

        /// The build layout is only written when "Debug Build Layout" is on (Preferences > Addressables).
        static void EnableLayout()
        {
            var cfg = Type.GetType("UnityEditor.AddressableAssets.Settings.ProjectConfigData" + Asm);
            var prop = cfg == null ? null : cfg.GetProperty("GenerateBuildLayout", BindingFlags.Public | BindingFlags.Static);
            if (prop == null || !prop.CanWrite || (bool)prop.GetValue(null, null)) return;
            prop.SetValue(null, true, null);
            Debug.Log("[BuildLens] Turned on Addressables \"Debug Build Layout\" so BuildLens can show your bundles.");
        }

        /// Addressables 2.x+ raises an internal event with the finished layout. Using it avoids reading the
        /// layout file, which can be empty or locked when read back (seen with Addressables 5.0).
        static void HookLayoutCompleted()
        {
            try
            {
                var task = Type.GetType("UnityEditor.AddressableAssets.Build.BuildPipelineTasks.BuildLayoutGenerationTask" + Asm);
                var ev = task == null ? null : task.GetEvent("LayoutCompleted", BindingFlags.NonPublic | BindingFlags.Public | BindingFlags.Static);
                var add = ev == null ? null : ev.GetAddMethod(true);
                if (add == null) return;   // older Addressables: the layout file is read instead
                var handler = Delegate.CreateDelegate(ev.EventHandlerType, typeof(BuildLensAddressables).GetMethod("OnLayout", BindingFlags.NonPublic | BindingFlags.Static));
                add.Invoke(null, new object[] { handler });
            }
            catch (Exception e) { Debug.LogWarning("[BuildLens] Could not listen for Addressables layouts: " + e.Message); }
        }

        static void OnLayout(string path, object layout)
        {
            lastLayout = layout; lastLayoutPath = path; lastLayoutAt = DateTime.UtcNow;
        }

        static void OnBuilt(object result)
        {
            var error = Get(result, "Error") as string;
            if (!string.IsNullOrEmpty(error)) return;
            var dur = Get(result, "Duration");
            startedAt = Ms(DateTime.UtcNow) - (dur != null ? (long)(Convert.ToDouble(dur) * 1000) : 0);
            if (pending) return;
            pending = true;
            EditorApplication.delayCall += Export;   // the layout file is written at the end of the build
        }

        static void Export()
        {
            pending = false;
            try
            {
                Data d = null;
                string source = null;
                if (lastLayout != null && (DateTime.UtcNow - lastLayoutAt).TotalMinutes < 10)
                {
                    d = Collect(lastLayout); source = lastLayoutPath;
                    lastLayout = null;
                }
                if (d == null || d.groups.Length == 0)
                {
                    var path = LatestLayoutFile();
                    var layoutType = Type.GetType("UnityEditor.AddressableAssets.Build.Layout.BuildLayout" + Asm);
                    var layout = path == null || layoutType == null ? null : OpenLayout(layoutType, path);
                    if (layout != null) { var fromFile = Collect(layout); if (d == null || fromFile.groups.Length > 0) { d = fromFile; source = path; } }
                }
                if (d == null) { Debug.LogWarning("[BuildLens] No Addressables build layout found. Is \"Debug Build Layout\" on?"); return; }
                if (d.groups.Length == 0) { Debug.LogWarning("[BuildLens] The Addressables build layout has no groups, nothing to save. Layout: " + source); return; }
                Write(d);
            }
            catch (Exception e) { Debug.LogWarning("[BuildLens] Could not save the Addressables layout: " + e.Message); }
        }

        /// Newest buildlayout*.json under Library/com.unity.addressables written in the last 10 minutes.
        static string LatestLayoutFile()
        {
            var dir = Path.Combine(Path.GetDirectoryName(Application.dataPath), "Library", "com.unity.addressables");
            if (!Directory.Exists(dir)) return null;
            var f = new DirectoryInfo(dir).GetFiles("buildlayout*.json", SearchOption.AllDirectories)
                .OrderByDescending(x => x.LastWriteTimeUtc).FirstOrDefault();
            return f != null && (DateTime.UtcNow - f.LastWriteTimeUtc).TotalMinutes < 10 ? f.FullName : null;
        }

        static object OpenLayout(Type t, string path)
        {
            var open = t.GetMethods(BindingFlags.Public | BindingFlags.Static)
                .FirstOrDefault(m => m.Name == "Open" && m.GetParameters().Length >= 1 && m.GetParameters()[0].ParameterType == typeof(string));
            if (open == null) return null;
            var ps = open.GetParameters();
            var args = new object[ps.Length];
            // Read a copy: the Addressables Report window may still hold the file open.
            var copy = Path.Combine(Path.GetTempPath(), "buildlens-layout.json");
            try { File.Copy(path, copy, true); path = copy; } catch (Exception) { }
            args[0] = path;
            for (int i = 1; i < ps.Length; i++)
                args[i] = ps[i].ParameterType == typeof(bool) ? (object)true : ps[i].HasDefaultValue ? ps[i].DefaultValue : null;
            var layout = open.Invoke(null, args);
            var full = layout == null ? null : t.GetMethod("ReadFull", Type.EmptyTypes);
            if (full != null) full.Invoke(layout, null);
            return layout;
        }

        static object Get(object o, string name)
        {
            if (o == null) return null;
            var t = o.GetType();
            var f = t.GetField(name, BindingFlags.Public | BindingFlags.Instance);
            if (f != null) return f.GetValue(o);
            var p = t.GetProperty(name, BindingFlags.Public | BindingFlags.Instance);
            return p != null ? p.GetValue(o, null) : null;
        }
        static IEnumerable<object> List(object o, string name)
        {
            var v = Get(o, name) as System.Collections.IEnumerable;
            if (v == null) yield break;
            foreach (var x in v) if (x != null) yield return x;
        }
        static long Num(object o, string name)
        {
            var v = Get(o, name);
            try { return v == null ? 0 : Convert.ToInt64(v); } catch (Exception) { return 0; }
        }
        static string Str(object o, string name) { var v = Get(o, name); return v == null ? "" : v.ToString(); }

        static long Ms(DateTime t) { return (long)(t.ToUniversalTime() - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds; }

        static Data Collect(object layout)
        {
            var target = EditorUserBuildSettings.activeBuildTarget;
            var d = new Data
            {
                unity = Application.unityVersion,
                projectPath = Path.GetDirectoryName(Application.dataPath),
                platform = target.ToString(),
                target = (int)target,
                startedAt = startedAt,
                durationMs = (long)(Convert.ToDouble(Get(layout, "Duration") ?? 0.0) * 1000),
                packageVersion = Str(layout, "PackageVersion"),
            };
            var groups = new List<Group>();
            foreach (var g in List(layout, "Groups"))
            {
                var bundles = new List<Bundle>();
                foreach (var b in List(g, "Bundles"))
                {
                    var assets = new List<Asset>();
                    foreach (var f in List(b, "Files"))
                    {
                        foreach (var a in List(f, "Assets"))
                            assets.Add(new Asset { path = Str(a, "AssetPath"), size = Num(a, "SerializedSize") + Num(a, "StreamedSize"), address = Str(a, "AddressableName") });
                        foreach (var a in List(f, "OtherAssets"))
                            assets.Add(new Asset { path = Str(a, "AssetPath"), size = Num(a, "SerializedSize") + Num(a, "StreamedSize"), implicitAsset = true });
                    }
                    bundles.Add(new Bundle
                    {
                        name = Str(b, "Name"), fileSize = Num(b, "FileSize"), compression = Str(b, "Compression"),
                        dependencies = List(b, "Dependencies").Select(x => Str(x, "Name")).ToArray(),
                        assets = assets.ToArray(),
                    });
                }
                groups.Add(new Group { name = Str(g, "Name"), bundles = bundles.ToArray() });
            }
            d.groups = groups.ToArray();
            return d;
        }

        static void Write(Data d)
        {
            var dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "BuildLens", "reports");
            Directory.CreateDirectory(dir);
            d.writtenAt = Ms(DateTime.UtcNow);
            var path = Path.Combine(dir, "addr-" + DateTime.UtcNow.ToString("yyyyMMdd-HHmmss") + ".json");
            var tmp = path + ".tmp";
            File.WriteAllText(tmp, JsonUtility.ToJson(d));
            if (File.Exists(path)) File.Delete(path);
            File.Move(tmp, path);
            var bundles = d.groups.Sum(g => g.bundles.Length);
            var assets = d.groups.Sum(g => g.bundles.Sum(b => b.assets.Length));
            Debug.Log("[BuildLens] Addressables layout saved for BuildLens (" + d.groups.Length + " groups, " + bundles + " bundles, " + assets + " assets): " + path);
        }

        [Serializable] public class Data
        {
            public string format = "buildlens-addressables";
            public int version = FormatVersion;
            public string unity, projectPath, platform, packageVersion;
            public int target;
            public long startedAt, writtenAt, durationMs;
            public Group[] groups;
        }
        [Serializable] public class Group { public string name; public Bundle[] bundles; }
        [Serializable] public class Bundle { public string name, compression; public long fileSize; public string[] dependencies; public Asset[] assets; }
        [Serializable] public class Asset { public string path, address; public long size; public bool implicitAsset; }
    }
}
#endif
