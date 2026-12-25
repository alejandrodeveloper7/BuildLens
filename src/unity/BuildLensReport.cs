// BuildLens report exporter (format version 1).
//
// Put this file in any Editor folder of your Unity project (BuildLens can install it for you).
// After every Player build it saves Unity's own BuildReport as a small JSON file in
// %LOCALAPPDATA%\BuildLens\reports, where BuildLens picks it up: exact size of every asset
// (including what Editor.log leaves "not itemized"), build steps and output files.
// It does not change the build. Delete this file to stop it.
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
}
#endif
