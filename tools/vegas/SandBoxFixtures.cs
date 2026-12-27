/*
 * SandBox fixtures: makes small VEGAS projects that answer one question each about how VEGAS stores and draws things.
 *
 * Start with a NEW, EMPTY project (File > New), then Tools > Scripting > Run Script... It asks for a folder of its own
 * and which fixture to make, writes a picture and a sound there, builds the project and saves it as a new .veg in that
 * folder. It refuses a project that has tracks. Render the project afterwards to the same folder yourself (MP4, the
 * project's own size and rate, or a PNG sequence), and keep the .veg and the render together.
 *
 * Everything is set by name, so one script serves several VEGAS versions. What a version does not have is written to
 * "<fixture> log.txt" beside the project instead of stopping the script. No network, no registry, no other files.
 *
 * VEGAS Pro 13 or earlier: change "using ScriptPortal.Vegas;" to "using Sony.Vegas;".
 */
using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Text;
using System.Windows.Forms;
using ScriptPortal.Vegas;

public class EntryPoint
{
    public void FromVegas(Vegas vegas)
    {
        FolderBrowserDialog where = new FolderBrowserDialog();
        where.Description = "An empty folder for the fixture's project, picture and sound";
        if (where.ShowDialog() != DialogResult.OK) return;
        string[] kinds = { "3D", "Stretch", "Flip", "Plug-ins" };
        string[] asks =
        {
            "Make the 3D fixture? (each track one setting of 3D Track Motion, one second each; needs a render)",
            "Make the Stretch fixture? (each audio event one stretch method; the .veg alone already helps, a WAV render more)",
            "Make the Flip fixture? (Pan/Crop flips with Stretch to fill frame on and off; needs a render)",
            "Make the Plug-ins fixture? (every preset of the NewBlue, bitcrusher and vocoder plug-ins installed; needs a render)",
        };
        for (int i = 0; i < kinds.Length; i++)
        {
            DialogResult r = MessageBox.Show(asks[i], "SandBox fixtures", MessageBoxButtons.YesNoCancel);
            if (r == DialogResult.Cancel) return;
            if (r != DialogResult.Yes) continue;
            Fixtures f = new Fixtures(vegas, where.SelectedPath);
            string problem = f.Make(kinds[i]);
            MessageBox.Show(problem ?? ("Saved \"" + f.Saved + "\".\n" + f.Notes + " things this VEGAS did not take are in the log beside it.\n\nRender the project into the same folder, then File > New before the next fixture."), "SandBox fixtures");
            return;
        }
    }
}

public class Fixtures
{
    readonly object vegas;
    readonly string folder;
    readonly StringBuilder log = new StringBuilder();
    public string Saved;
    public int Notes;

    public Fixtures(object vegas, string folder) { this.vegas = vegas; this.folder = folder; }

    /** Makes one fixture; what went wrong, or null. */
    public string Make(string kind)
    {
        object project = Get(vegas, "Project");
        foreach (object t in Items(Get(project, "Tracks"))) return "This project has tracks. Choose File > New first: the script only builds in an empty project.";
        object video = Get(project, "Video");
        Set(video, "Width", 640); Set(video, "Height", 360); Set(video, "FrameRate", 30.0); Set(video, "PixelAspectRatio", 1.0);
        Set(video, "FieldOrder", "ProgressiveScan");
        try
        {
            if (kind == "3D") Space(project);
            else if (kind == "Stretch") Stretch(project);
            else if (kind == "Flip") Flip(project);
            else PlugIns(project);
        }
        catch (Exception e) { Note("stopped: " + Reason(e)); }
        Saved = Path.Combine(folder, "SandBox fixture " + kind + ".veg");
        if (File.Exists(Saved)) return "\"" + Saved + "\" is there already. Choose another folder, or move it away.";
        if (!Call(vegas, "SaveProject", Saved)) return "VEGAS did not save the project: " + log;
        File.WriteAllText(Path.Combine(folder, "SandBox fixture " + kind + " log.txt"), "VEGAS " + Get(vegas, "Version") + "\r\n" + log);
        return null;
    }

    // -- 3D Track Motion: track n shows only in second n ------------------------------------------------------------

    void Space(object project)
    {
        string picture = Picture();
        string[] tests =
        {
            "", "PositionX=100", "PositionY=100", "PositionZ=200", "PositionZ=-200", "Width=320", "Height=90", "Depth=400",
            "OrientationX=30", "OrientationY=30", "OrientationZ=30", "RotationX=30", "RotationY=30", "RotationZ=30",
            "OrientationX=35;OrientationY=50", "OrientationX=35;OrientationZ=50", "OrientationY=35;OrientationZ=50", "OrientationX=25;OrientationY=40;OrientationZ=60",
            "RotationX=35;RotationY=50", "RotationX=35;RotationZ=50", "RotationY=35;RotationZ=50", "RotationX=25;RotationY=40;RotationZ=60",
            "OrientationX=30;RotationY=40", "OrientationY=40;RotationX=30", "OrientationZ=45;RotationX=40",
            "RotationOffsetX=160;RotationZ=45", "RotationOffsetY=90;RotationX=50", "RotationOffsetZ=100;RotationY=50", "RotationOffsetX=160;OrientationZ=45",
            "PositionX=100;PositionZ=150;RotationY=45",
        };
        for (int i = 0; i < tests.Length; i++) SpaceTrack(project, picture, i, 1, tests[i], "3D " + (tests[i].Length == 0 ? "at rest" : tests[i]));
        // Two pictures through one another: neighbours in one second.
        SpaceTrack(project, picture, tests.Length, 1, "RotationY=40", "3D crossing A");
        SpaceTrack(project, picture, tests.Length, 1, "RotationY=-40", "3D crossing B");
        // Moving: four keyframes a second apart, each curve kind once.
        object moving = SpaceTrack(project, picture, tests.Length + 1, 4, "PositionX=-200", "3D moving");
        string[] curves = { "Fast", "Slow", "Smooth", "Sharp" };
        for (int k = 1; k <= 3; k++)
        {
            object key = Result(Get(moving, "TrackMotion"), "InsertMotionKeyframe", Seconds(tests.Length + 1 + k));
            if (key == null) { Note("no motion keyframe at " + k); continue; }
            Apply(key, k == 1 ? "PositionX=200;RotationY=45" : k == 2 ? "PositionZ=300;RotationX=45" : "PositionY=100;OrientationZ=90");
            Set(key, "Type", curves[k]);
        }
        // A parent in 3D over two children, one in 3D, and the same with a flat parent.
        for (int flat = 0; flat < 2; flat++)
        {
            int at = tests.Length + 5 + flat;
            object parent = Track(project, true, "3D parent" + (flat == 1 ? " (flat)" : ""));
            object a = SpaceTrack(project, picture, at, 1, "PositionX=-120;RotationY=30", "child in 3D");
            object b = SpaceTrack(project, picture, at, 1, null, "child in 2D");
            Set(a, "CompositeNestingLevel", 1); Set(b, "CompositeNestingLevel", 1);
            if (!Call(parent, "SetParentCompositeMode", EnumOf("CompositeMode", flat == 1 ? "SrcAlpha" : "SrcAlpha3D"), false)) Set(parent, "ParentCompositeMode", flat == 1 ? "SrcAlpha" : "SrcAlpha3D");
            object motion = Get(parent, "ParentTrackMotion") ?? Get(parent, "ParentMotion");
            object key = First(Get(motion, "MotionKeyframes"));
            if (key == null) Note("no parent motion for \"" + (flat == 1 ? "flat" : "3D") + "\" parent"); else Apply(key, flat == 1 ? "PositionX=60;RotationZ=20" : "RotationY=50;PositionZ=100");
        }
    }

    object SpaceTrack(object project, string picture, int second, double length, string settings, string name)
    {
        object track = Track(project, true, name);
        Still(track, picture, second, length);
        if (settings == null) return track;
        if (!Set(track, "CompositeMode", "SrcAlpha3D")) Call(track, "SetCompositeMode", EnumOf("CompositeMode", "SrcAlpha3D"), false);
        object key = First(Get(Get(track, "TrackMotion"), "MotionKeyframes"));
        if (key == null) Note("no motion keyframe on \"" + name + "\""); else Apply(key, settings);
        return track;
    }

    void Apply(object key, string settings)
    {
        foreach (string s in settings.Split(new char[] { ';' }, StringSplitOptions.RemoveEmptyEntries))
        {
            string[] kv = s.Split('=');
            Set(key, kv[0], double.Parse(kv[1], CultureInfo.InvariantCulture));
        }
    }

    // -- Stretch methods of audio events -----------------------------------------------------------------------------

    void Stretch(object project)
    {
        string sound = Sound();
        object track = Track(project, false, "Stretch");
        List<string[]> tests = new List<string[]>();
        foreach (string a in new string[] { "Pro", "Efficient", "SoloistMonophonic", "SoloistSpeech" }) tests.Add(new string[] { "Elastique", "ElastiqueAttribute", a });
        for (int i = 1; i <= 19; i++) tests.Add(new string[] { "Classic", "ClassicAttribute", "A" + i.ToString("00") });
        tests.Add(new string[] { "None", null, null });
        int at = 0;
        foreach (double rate in new double[] { 0.8, 1.0 }) foreach (string[] t in tests)
        {
            object e = Clip(track, sound, at, 2.0 / rate, false);
            at += 3;
            string name = t[0] + (t[2] == null ? "" : " " + t[2]);
            if (e == null) { Note("no event for " + name); continue; }
            if (rate != 1.0) Set(e, "PlaybackRate", rate);
            if (!Set(e, "Method", t[0])) continue;
            // The names of the attributes differ by version: all this one has are in the log.
            if (t[1] != null && !Set(e, t[1], t[2])) Names(e, t[1]);
            Set(e, "PitchSemis", -3.0);
            Note("at " + (at - 3) + " s: " + name + ", rate " + rate.ToString(CultureInfo.InvariantCulture) + ", pitch " + Get(e, "PitchSemis") + "; reads back " + Get(e, "Method") + " / " + (t[1] == null ? "-" : Get(e, t[1])), false);
        }
        // Formants and lock, one at a time.
        foreach (string s in new string[] { "FormantLock=1", "FormantShift=4", "PitchLock=1" })
        {
            object e = Clip(track, sound, at, 2.5, false);
            at += 3;
            if (e == null) continue;
            Set(e, "Method", "Elastique"); Set(e, "PitchSemis", 5.0);
            string[] kv = s.Split('=');
            object now = Get(e, kv[0]);
            Set(e, kv[0], now is bool ? (object)true : double.Parse(kv[1], CultureInfo.InvariantCulture));
            Note("at " + (at - 3) + " s: élastique, pitch 5, " + s, false);
        }
    }

    // -- Pan/Crop flips ----------------------------------------------------------------------------------------------

    void Flip(object project)
    {
        string picture = Picture();
        object track = Track(project, true, "Flip");
        int at = 0;
        // The part of the picture shown: all of it, its upper left quarter, a tall part, one turned.
        double[][] boxes = { new double[] { 0, 0, 640, 360 }, new double[] { 0, 0, 320, 180 }, new double[] { 60, 20, 200, 300 }, new double[] { -100, -80, 840, 520 } };
        foreach (bool fill in new bool[] { true, false }) foreach (double[] b in boxes) for (int f = 0; f < 4; f++) foreach (double turn in new double[] { 0, 0.5 })
        {
            object e = Still(track, picture, at, 0.5);
            string name = (fill ? "fill" : "no fill") + ", box " + b[0] + " " + b[1] + " " + b[2] + " " + b[3] + (f % 2 == 1 ? ", horizontal" : "") + (f > 1 ? ", vertical" : "") + (turn != 0 ? ", turned" : "");
            Note("at " + (at * 0.5).ToString(CultureInfo.InvariantCulture) + " s: " + name, false);
            at++;
            if (e == null) continue;
            object motion = Get(e, "VideoMotion");
            Set(motion, "ScaleToFill", fill);
            object key = First(Get(motion, "Keyframes"));
            double l = b[0], t = b[1], r = b[0] + b[2], d = b[1] + b[3];
            // A mirrored box has its corners the other way round.
            if (f % 2 == 1) { double x = l; l = r; r = x; }
            if (f > 1) { double y = t; t = d; d = y; }
            object bounds = New("VideoMotionBounds", Vertex(l, t), Vertex(r, t), Vertex(r, d), Vertex(l, d));
            if (key == null || bounds == null) { Note("no Pan/Crop box for " + name); continue; }
            Set(key, "Bounds", bounds);
            if (turn != 0) Call(key, "RotateBy", turn);
        }
    }

    object Vertex(double x, double y) { return New("VideoMotionVertex", x, y); }

    // -- Plug-ins: every preset of the ones asked about ----------------------------------------------------------------

    void PlugIns(object project)
    {
        string picture = Picture(), sound = Sound();
        object track = Track(project, true, "Video plug-ins");
        string[] wanted = { "NewBlue ME ", "NewBlue AE Dream", "NewBlue FE " };
        int at = 0;
        foreach (object node in Nodes(Get(vegas, "VideoFX"), wanted)) at = Presets(track, picture, node, at, true);
        object audio = Track(project, false, "Audio plug-ins");
        int from = 0;
        foreach (object node in Nodes(Get(vegas, "AudioFX"), new string[] { "4ormulator", "CMT_Bitcrusher", "Resolume Bitcrusher", "Vocodex", "IL Vocodex" })) from = Presets(audio, sound, node, from, false);
    }

    int Presets(object track, string file, object node, int at, bool video)
    {
        List<string> names = new List<string>();
        names.Add(null);
        foreach (object p in Items(Get(node, "Presets"))) if (names.Count < 60) names.Add("" + Get(p, "Name"));
        foreach (string preset in names)
        {
            object e = video ? Still(track, file, at, 1) : Clip(track, file, at * 3, 2, false);
            object fx = New("Effect", node);
            if (e == null || fx == null || !Call(Get(e, "Effects"), "Add", fx)) { Note("could not add " + Get(node, "Name")); return at; }
            if (preset != null) Set(fx, "Preset", preset);
            StringBuilder s = new StringBuilder("at " + (video ? at : at * 3) + " s: " + Get(node, "Name") + " " + Get(node, "UniqueID") + (preset == null ? " (as added)" : " preset \"" + preset + "\""));
            object ofx = Get(fx, "OFXEffect");
            if (ofx != null) foreach (object p in Items(Get(ofx, "Parameters"))) s.Append("; " + Get(p, "Name") + " = " + Show(Get(p, "Value")));
            Note(s.ToString(), false);
            at++;
        }
        return at;
    }

    static string Show(object v)
    {
        if (v == null) return "-";
        IFormattable f = v as IFormattable;
        if (v.GetType().IsPrimitive || v is string) return f != null ? f.ToString(null, CultureInfo.InvariantCulture) : v.ToString();
        StringBuilder s = new StringBuilder("(");
        foreach (string n in new string[] { "X", "Y", "Z", "R", "G", "B", "A", "Index", "Name" }) { object o = Get(v, n); if (o != null) s.Append((s.Length > 1 ? ", " : "") + Show(o)); }
        return s.Length > 1 ? s + ")" : v.ToString();
    }

    IEnumerable<object> Nodes(object root, string[] starts)
    {
        List<object> found = new List<object>();
        Dictionary<string, bool> seen = new Dictionary<string, bool>();
        Walk(root, starts, found, seen, 0);
        return found;
    }
    void Walk(object node, string[] starts, List<object> found, Dictionary<string, bool> seen, int depth)
    {
        if (depth > 10) return;
        foreach (object c in Items(node))
        {
            if (Equals(Get(c, "IsContainer"), true)) { Walk(c, starts, found, seen, depth + 1); continue; }
            string name = "" + Get(c, "Name"), id = "" + Get(c, "UniqueID");
            foreach (string s in starts) if (name.StartsWith(s, StringComparison.OrdinalIgnoreCase) && !seen.ContainsKey(id)) { seen[id] = true; found.Add(c); }
        }
    }

    // -- Tracks, events, media -----------------------------------------------------------------------------------------

    object Track(object project, bool video, string name)
    {
        // New ones go below the ones there are.
        int n = 0;
        foreach (object x in Items(Get(project, "Tracks"))) n++;
        object track = New(video ? "VideoTrack" : "AudioTrack", project, n, name) ?? New(video ? "VideoTrack" : "AudioTrack", n, name);
        if (track == null) throw new InvalidOperationException("this VEGAS makes no tracks by a script the way known here");
        if (!Call(Get(project, "Tracks"), "Add", track)) throw new InvalidOperationException("the track could not be added");
        return track;
    }

    object Still(object track, string file, double at, double length) { return Clip(track, file, length == 0.5 ? at * 0.5 : at, length, true); }

    object Clip(object track, string file, double at, double length, bool video)
    {
        object media = New("Media", file) ?? Static("Media", "CreateInstance", Get(vegas, "Project"), file);
        object stream = media == null ? null : Result(media, video ? "GetVideoStreamByIndex" : "GetAudioStreamByIndex", 0);
        if (stream == null) { Note("the file could not be read: " + Path.GetFileName(file)); return null; }
        object e = Result(track, video ? "AddVideoEvent" : "AddAudioEvent", Seconds(at), Seconds(length));
        if (e == null || !Call(e, "AddTake", stream)) { Note("no event at " + at.ToString(CultureInfo.InvariantCulture)); return null; }
        return e;
    }

    object Seconds(double s) { return Static("Timecode", "FromMilliseconds", s * 1000) ?? Static("Timecode", "FromSeconds", s); }

    /** 640 x 360: a grid of 40, a gradient, and corners of four colors, so that no turn or flip looks like another. */
    string Picture()
    {
        string path = Path.Combine(folder, "SandBox fixture.bmp");
        if (File.Exists(path)) return path;
        const int w = 640, h = 360;
        using (BinaryWriter b = new BinaryWriter(File.Create(path)))
        {
            b.Write((byte)'B'); b.Write((byte)'M'); b.Write(54 + w * h * 3); b.Write(0); b.Write(54);
            b.Write(40); b.Write(w); b.Write(h); b.Write((short)1); b.Write((short)24); b.Write(0); b.Write(w * h * 3); b.Write(3780); b.Write(3780); b.Write(0); b.Write(0);
            for (int row = h - 1; row >= 0; row--) for (int x = 0; x < w; x++)
            {
                int r = 40 + x * 160 / w, g = 40 + row * 160 / h, u = 100;
                if (x % 40 == 0 || row % 40 == 0) { r = g = u = 235; }
                if (x < 80 && row < 80) { r = 255; g = 0; u = 0; }
                else if (x >= w - 80 && row < 80) { r = 0; g = 255; u = 0; }
                else if (x < 80 && row >= h - 80) { r = 0; g = 0; u = 255; }
                else if (x >= w - 80 && row >= h - 80) { r = 255; g = 255; u = 0; }
                b.Write((byte)u); b.Write((byte)g); b.Write((byte)r);
            }
        }
        return path;
    }

    /** Two seconds at 48 kHz: a click, a rising tone with overtones in a syllable's rhythm, and a high one on the right. */
    string Sound()
    {
        string path = Path.Combine(folder, "SandBox fixture.wav");
        if (File.Exists(path)) return path;
        const int rate = 48000, n = rate * 2;
        using (BinaryWriter b = new BinaryWriter(File.Create(path)))
        {
            b.Write(Encoding.ASCII.GetBytes("RIFF")); b.Write(36 + n * 4); b.Write(Encoding.ASCII.GetBytes("WAVEfmt ")); b.Write(16); b.Write((short)1); b.Write((short)2); b.Write(rate); b.Write(rate * 4); b.Write((short)4); b.Write((short)16);
            b.Write(Encoding.ASCII.GetBytes("data")); b.Write(n * 4);
            for (int i = 0; i < n; i++)
            {
                double t = (double)i / rate, f = 2 * Math.PI * (140 * t + 30 * t * t), l = 0;
                for (int k = 1; k <= 12; k++) l += Math.Sin(f * k) / k * Math.Exp(-Math.Pow((140.0 * k - 700) / 900, 2));
                l *= 0.35 * (0.55 + 0.45 * Math.Sin(2 * Math.PI * 4 * t));
                if (i < 48) l = 0.9;
                double r = 0.3 * Math.Sin(2 * Math.PI * 1000 * t) + (i < 48 ? 0.6 : 0);
                b.Write((short)Math.Max(-32768, Math.Min(32767, l * 32767))); b.Write((short)Math.Max(-32768, Math.Min(32767, r * 32767)));
            }
        }
        return path;
    }

    // -- VEGAS by name -------------------------------------------------------------------------------------------------

    void Note(string s) { Note(s, true); }
    void Note(string s, bool problem) { if (problem) Notes++; log.Append(problem ? "! " : "  ").Append(s).Append("\r\n"); }
    static string Reason(Exception e) { while (e is TargetInvocationException && e.InnerException != null) e = e.InnerException; return e.GetType().Name + ": " + e.Message; }

    Type Named(string name) { return vegas.GetType().Assembly.GetType(vegas.GetType().Namespace + "." + name); }
    object EnumOf(string type, string value) { Type t = Named(type); try { return t == null ? null : Enum.Parse(t, value, true); } catch { return null; } }

    static object Get(object o, string name)
    {
        if (o == null) return null;
        try { PropertyInfo p = o.GetType().GetProperty(name); return p == null || p.GetIndexParameters().Length > 0 ? null : p.GetValue(o, null); } catch { return null; }
    }
    static IEnumerable<object> Items(object o)
    {
        List<object> all = new List<object>();
        IEnumerable e = o as IEnumerable;
        if (e == null || o is string) return all;
        try { foreach (object x in e) all.Add(x); } catch { }
        return all;
    }
    static object First(object o) { foreach (object x in Items(o)) return x; return null; }

    /** `v` as the type asked for: numbers between their kinds, names as enumerations. */
    static bool Fit(object v, Type t, out object r)
    {
        r = v;
        if (v == null) return !t.IsValueType;
        if (t.IsInstanceOfType(v)) return true;
        Type u = Nullable.GetUnderlyingType(t) ?? t;
        try
        {
            if (u.IsEnum && v is string) { r = Enum.Parse(u, (string)v, true); return true; }
            if (u.IsPrimitive && v is IConvertible && !(v is string) && u != typeof(bool) && !(v is bool)) { r = Convert.ChangeType(v, u, CultureInfo.InvariantCulture); return true; }
        }
        catch { }
        return false;
    }
    bool Set(object o, string name, object value)
    {
        if (o == null) { Note("nothing to set " + name + " on"); return false; }
        PropertyInfo p = o.GetType().GetProperty(name);
        object v;
        if (p == null || !p.CanWrite) { Note(o.GetType().Name + " has no " + name + " to set"); return false; }
        if (!Fit(value, p.PropertyType, out v)) { Note(o.GetType().Name + "." + name + " does not take " + value); return false; }
        try { p.SetValue(o, v, null); return true; } catch (Exception e) { Note(o.GetType().Name + "." + name + " = " + value + ": " + Reason(e)); return false; }
    }
    void Names(object o, string name)
    {
        PropertyInfo p = o.GetType().GetProperty(name);
        if (p != null && p.PropertyType.IsEnum) Note(name + " can be: " + string.Join(", ", Enum.GetNames(p.PropertyType)), false);
    }
    static bool Match(ParameterInfo[] ps, object[] args, out object[] fit)
    {
        fit = new object[ps.Length];
        if (ps.Length != args.Length) return false;
        for (int i = 0; i < ps.Length; i++) if (!Fit(args[i], ps[i].ParameterType, out fit[i])) return false;
        return true;
    }
    bool Invoke(Type t, object o, string name, object[] args, out object result)
    {
        result = null;
        foreach (MethodInfo m in t.GetMethods(BindingFlags.Public | (o == null ? BindingFlags.Static | BindingFlags.FlattenHierarchy : BindingFlags.Instance)))
        {
            object[] fit;
            if (m.Name != name || m.IsGenericMethod || !Match(m.GetParameters(), args, out fit)) continue;
            try { result = m.Invoke(o, fit); return !(result is bool) || (bool)result; } catch (Exception e) { Note(t.Name + "." + name + ": " + Reason(e)); return false; }
        }
        return false;
    }
    bool Call(object o, string name, params object[] args) { object r; return o != null && Invoke(o.GetType(), o, name, args, out r); }
    object Result(object o, string name, params object[] args) { object r; return o != null && Invoke(o.GetType(), o, name, args, out r) ? r : null; }
    object Static(string type, string name, params object[] args) { object r; Type t = Named(type); return t != null && Invoke(t, null, name, args, out r) ? r : null; }
    object New(string type, params object[] args)
    {
        Type t = Named(type);
        if (t == null) return null;
        foreach (ConstructorInfo c in t.GetConstructors())
        {
            object[] fit;
            if (!Match(c.GetParameters(), args, out fit)) continue;
            try { return c.Invoke(fit); } catch (Exception e) { Note("new " + type + ": " + Reason(e)); }
        }
        return null;
    }
}
