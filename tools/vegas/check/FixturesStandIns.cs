// Stand-ins for the parts of VEGAS's scripting interface SandBoxFixtures.cs uses (outside VEGAS only), and a run of
// each fixture that prints what was made. They follow the interface as its documentation names it; VEGAS decides.
using System;
using System.Collections.Generic;
using System.IO;

namespace System.Windows.Forms
{
    public enum DialogResult { OK, Yes, No, Cancel }
    public enum MessageBoxButtons { YesNoCancel }
    public class FolderBrowserDialog { public string Description, SelectedPath = "."; public DialogResult ShowDialog() { return DialogResult.OK; } }
    public static class MessageBox { public static DialogResult Show(string a, string b) { return DialogResult.OK; } public static DialogResult Show(string a, string b, MessageBoxButtons c) { return DialogResult.No; } }
}
namespace ScriptPortal.Vegas
{
    public enum CompositeMode { SrcAlpha, SrcAlpha3D }
    public enum VideoKeyframeType { Linear, Hold, Slow, Fast, Smooth, Sharp }
    public enum TimeStretchPitchShift { Elastique, Classic, None }
    public enum ElastiqueStretchAttributes { Pro, Efficient, SoloistMonophonic, SoloistSpeech }
    public enum ClassicStretchAttributes { A01, A02, A03, A04, A05, A06, A07, A08, A09, A10, A11, A12, A13, A14, A15, A16, A17, A18, A19 }
    public enum VideoFieldOrder { ProgressiveScan }
    public class Timecode { public double Ms; public static Timecode FromMilliseconds(double ms) { return new Timecode { Ms = ms }; } }
    public class Preset { public string Name { get; set; } }
    public class PlugInNode : List<PlugInNode> { public string Name { get; set; } public string UniqueID { get; set; } public bool IsContainer { get; set; } public List<Preset> Presets { get; set; } public PlugInNode() { Presets = new List<Preset>(); } }
    public class OFXDouble2D { public double X { get; set; } public double Y { get; set; } }
    public class OFXParameter { public string Name { get; set; } public object Value { get; set; } }
    public class OFXEffect { public List<OFXParameter> Parameters { get; set; } }
    public class Effect { public PlugInNode PlugIn { get; private set; } public string Preset { get; set; } public OFXEffect OFXEffect { get; set; } public Effect(PlugInNode n) { PlugIn = n; if (n.UniqueID.Contains("Svfx")) OFXEffect = new OFXEffect { Parameters = new List<OFXParameter> { new OFXParameter { Name = "Center", Value = new OFXDouble2D { X = 0.5, Y = 0.25 } }, new OFXParameter { Name = "Blend", Value = 0.5 } } }; } }
    public class MediaStream { public bool Video; }
    public class Media { public string File; public Media(string f) { if (!System.IO.File.Exists(f)) throw new FileNotFoundException(f); File = f; } public MediaStream GetVideoStreamByIndex(int i) { return File.EndsWith(".bmp") ? new MediaStream { Video = true } : null; } public MediaStream GetAudioStreamByIndex(int i) { return new MediaStream(); } }
    public class VideoMotionVertex { public float X, Y; public VideoMotionVertex(float x, float y) { X = x; Y = y; } }
    public class VideoMotionBounds { public VideoMotionVertex A, B, C, D; public VideoMotionBounds(VideoMotionVertex a, VideoMotionVertex b, VideoMotionVertex c, VideoMotionVertex d) { A = a; B = b; C = c; D = d; } }
    public class VideoMotionKeyframe { public VideoMotionBounds Bounds { get; set; } public double Turn; public void RotateBy(double r) { Turn += r; } }
    public class VideoMotion { public bool ScaleToFill { get; set; } public List<VideoMotionKeyframe> Keyframes { get; private set; } public VideoMotion() { ScaleToFill = true; Keyframes = new List<VideoMotionKeyframe> { new VideoMotionKeyframe() }; } }
    public class TrackEvent { public Timecode Start, Length; public MediaStream Take; public List<Effect> Effects { get; private set; } public TrackEvent() { Effects = new List<Effect>(); } public object AddTake(MediaStream s) { Take = s; return s; } public double PlaybackRate { get; set; } }
    public class VideoEvent : TrackEvent { public VideoMotion VideoMotion { get; private set; } public VideoEvent() { VideoMotion = new VideoMotion(); } }
    public class AudioEvent : TrackEvent { public TimeStretchPitchShift Method { get; set; } public ElastiqueStretchAttributes ElastiqueAttribute { get; set; } public ClassicStretchAttributes ClassicAttribute { get; set; } public double PitchSemis { get; set; } public bool PitchLock { get; set; } public bool FormantLock { get; set; } public double FormantShift { get; set; } }
    public class TrackMotionKeyframe
    {
        public double PositionX { get; set; } public double PositionY { get; set; } public double PositionZ { get; set; } public double Width { get; set; } public double Height { get; set; } public double Depth { get; set; }
        public double OrientationX { get; set; } public double OrientationY { get; set; } public double OrientationZ { get; set; } public double RotationX { get; set; } public double RotationY { get; set; } public double RotationZ { get; set; }
        public double RotationOffsetX { get; set; } public double RotationOffsetY { get; set; } public double RotationOffsetZ { get; set; } public VideoKeyframeType Type { get; set; }
    }
    public class TrackMotion { public List<TrackMotionKeyframe> MotionKeyframes { get; private set; } public TrackMotion() { MotionKeyframes = new List<TrackMotionKeyframe> { new TrackMotionKeyframe() }; } public TrackMotionKeyframe InsertMotionKeyframe(Timecode t) { TrackMotionKeyframe k = new TrackMotionKeyframe(); MotionKeyframes.Add(k); return k; } }
    public class Track { public string Name { get; set; } public List<TrackEvent> Events = new List<TrackEvent>(); public int CompositeNestingLevel { get; set; } }
    public class VideoTrack : Track { public VideoTrack(Project p, int i, string n) { Name = n; TrackMotion = new TrackMotion(); ParentTrackMotion = new TrackMotion(); } public CompositeMode CompositeMode { get; set; } public CompositeMode Parent; public void SetParentCompositeMode(CompositeMode m, bool b) { Parent = m; } public TrackMotion TrackMotion { get; private set; } public TrackMotion ParentTrackMotion { get; private set; } public VideoEvent AddVideoEvent(Timecode a, Timecode b) { VideoEvent e = new VideoEvent { Start = a, Length = b }; Events.Add(e); return e; } }
    public class AudioTrack : Track { public AudioTrack(Project p, int i, string n) { Name = n; } public AudioEvent AddAudioEvent(Timecode a, Timecode b) { AudioEvent e = new AudioEvent { Start = a, Length = b, PlaybackRate = 1 }; Events.Add(e); return e; } }
    public class ProjectVideoProperties { public int Width { get; set; } public int Height { get; set; } public double FrameRate { get; set; } public double PixelAspectRatio { get; set; } public VideoFieldOrder FieldOrder { get; set; } }
    public class Project { public ProjectVideoProperties Video { get; private set; } public List<Track> Tracks { get; private set; } public Project() { Video = new ProjectVideoProperties(); Tracks = new List<Track>(); } }
    public class Vegas { public string Version { get { return "stand-in"; } } public Project Project { get; set; } public PlugInNode VideoFX { get; set; } public PlugInNode AudioFX { get; set; } public bool SaveProject(string f) { File.WriteAllText(f, "stand-in"); return true; } }
}
public static class RunFixtures
{
    static ScriptPortal.Vegas.PlugInNode Node(string name, string id, params string[] presets) { ScriptPortal.Vegas.PlugInNode n = new ScriptPortal.Vegas.PlugInNode { Name = name, UniqueID = id }; foreach (string p in presets) n.Presets.Add(new ScriptPortal.Vegas.Preset { Name = p }); return n; }
    public static int Main(string[] args)
    {
        string dir = args.Length > 0 ? args[0] : Path.Combine(Path.GetTempPath(), "sandbox-fixtures-" + Guid.NewGuid());
        Directory.CreateDirectory(dir);
        int bad = 0;
        foreach (string kind in new string[] { "3D", "Stretch", "Flip", "Plug-ins" })
        {
            ScriptPortal.Vegas.Vegas v = new ScriptPortal.Vegas.Vegas { Project = new ScriptPortal.Vegas.Project() };
            ScriptPortal.Vegas.PlugInNode all = new ScriptPortal.Vegas.PlugInNode { Name = "All", UniqueID = "", IsContainer = true };
            all.Add(Node("NewBlue ME Motion Blur - OpenFX", "{Svfx:com.NewBlue.MEMotionBlur}", "(Default)")); all.Add(Node("NewBlue ME Warp", "{ECCD97FA-0799-4982-9EF1-0C0EC7C58A23}", "Harsh", "Molten"));
            v.VideoFX = new ScriptPortal.Vegas.PlugInNode { UniqueID = "" }; v.VideoFX.Add(all); v.VideoFX.Add(all[0]);
            v.AudioFX = new ScriptPortal.Vegas.PlugInNode { UniqueID = "" }; v.AudioFX.Add(Node("Resolume Bitcrusher", "{52424352-9BF8-497C-0260-0007E95D36FA}"));
            Fixtures f = new Fixtures(v, dir);
            string problem = f.Make(kind);
            int events = 0; foreach (ScriptPortal.Vegas.Track t in v.Project.Tracks) events += t.Events.Count;
            Console.WriteLine(kind + ": " + (problem ?? "made") + ", " + v.Project.Tracks.Count + " tracks, " + events + " events, " + f.Notes + " problems");
            if (problem != null || f.Notes > 0) { bad++; Console.WriteLine(File.ReadAllText(Path.Combine(dir, "SandBox fixture " + kind + " log.txt"))); }
            // A second run in a project with tracks changes nothing.
            if (new Fixtures(v, dir).Make(kind) == null) { bad++; Console.WriteLine("built in a project that had tracks"); }
        }
        return bad;
    }
}
