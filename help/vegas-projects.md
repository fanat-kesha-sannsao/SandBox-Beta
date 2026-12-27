# VEGAS projects

A lot of YTP and YTPMV history lives in old VEGAS Pro projects, and SandBox can open them. It reads a `.veg` file and turns it into a SandBox project you can keep editing, rendering and saving as a `.sbx`. Nothing about your original changes: the `.veg` is only ever **read**. SandBox never writes to it, never runs anything it names (plug-ins, scripts) and never follows the file paths stored inside it, so opening a project from someone else is safe.

## Opening a .veg

Use **File › Import VEGAS Project (.veg)…**, **Open VEGAS Project (.veg)…** in Welcome, or just open the `.veg` with File › Open Project… (Ctrl+O). SandBox reads the file, builds the project and shows the **Native Compatibility Report** right away, so you know what came across and what did not. If the file is damaged or is not a VEGAS project, you get a message and your current project stays exactly as it was.

The project formats SandBox has been measured on are those of **VEGAS 8.0, Pro 11.1 and Pro 12.0**. Other versions from that era may well open, since the reader goes by the size each record states rather than by guessing, but they have not been checked against real projects yet. If one fails or looks wrong, a report with the `.veg` (only if you are fine sharing it) helps a lot.

## Connecting the media

A `.veg` names the media files by where they were on the original computer, often a path that does not exist on yours. Because SandBox never goes looking on its own, the imported project starts with its media **not connected**. Open **File › Locate Missing Media…** and point SandBox at each file, or use **Search a Folder…** to pick the folder where you keep the project's media and let it find every file by name. Each source only has to be located once: every event that used it is connected together. After that, save the project as a `.sbx`, and next time you just open that.

## What comes across

The import carries over a lot of a typical project: tracks (with their names, colors, switches, volume, pan and compositing), events and takes, groups, subclips (listed in Project Media, also the ones no event uses), generated media such as text and solid colors, Pan/Crop with its keyframes and masks, fades and crossfades with their curves, transitions, playback rate and reverse, pitch, velocity envelopes, Normalize, resample modes and the undersample rate, compositing modes and parent tracks, Track Motion, track envelopes, Video and Audio FX that SandBox has, the Video Output FX, the Master Bus faders, markers, regions and the ruler settings.

Effects are matched by their plug-in identity, never by their preset name. VEGAS's own plug-ins are mapped to SandBox's versions, and since 0.4.0 so are eleven of NewBlue's effects from the time VEGAS came with them (see [Plug-ins](#plug-ins-and-the-plugin-manager)). Anything SandBox reads but cannot render, such as a plug-in it does not have or a third-party effect, is **kept in the project as a native record**. It is saved with the `.sbx` and listed in the report, so nothing is quietly lost, and a later SandBox may be able to carry it over (see Re-evaluate below).

Projects from **old versions** keep some things differently, and 0.3.4 learned one of them: the audio track effects of VEGAS 5 (and versions around it) were missed before, and now come in with their settings. If you imported such a project with an earlier SandBox, **Re-evaluate Native Compatibility** (below) adds them when you give it the original `.veg`. Only a VEGAS 5 project was available to check this with, so if one from VEGAS 4, 6 or 7 misses something, a report helps.

**3D tracks** come in as they are: a track or a parent in 3D Source Alpha keeps its mode, its place, size, orientation, rotation and depth, with every keyframe.

**Stretched audio** comes in with its length, its pitch *and* the method VEGAS used for it, matched to the closest one SandBox has (see [Audio](audio.md#stretching-and-pitching-a-sound)). VEGAS's own (élastique) is a commercial library that SandBox does not have, so it is close, not the same.

## The Native Compatibility Report

**File › Native Compatibility Report…** has two views. **Original Import** is written once, when the project is imported, and never changes afterwards; it is the honest record of what the `.veg` contained. **Current** describes the project as it is now, after your edits, saving and reopening. Both can be exported as JSON for a bug report. Each item has a status:

| Status | What it means |
|---|---|
| Verified | Compared with VEGAS's own output. |
| Implemented | Carried over and working; exact parity with VEGAS not compared yet. |
| Partial | Carried over with some settings or behavior missing. |
| Inferred | Carried over on SandBox's own reading of the file; worth checking against VEGAS. |
| Preserved | Kept in the project and saved, but not rendered. |
| Unsupported | Not represented; the result differs from VEGAS here. |
| Unreadable | Could not be read from the file. |

When you render a project that still has preserved items, **Render As** lists them and asks you to tick **Render without them** first, with a button to review the report. That way you never render a video that is missing a part without knowing.

## Plug-ins and the Plugin Manager

A browser cannot run Windows plug-ins (OFX, VST or the older DirectX ones), and SandBox does not pretend to. What it can do is run an effect of its own in a plug-in's place. **Options › Plugin Manager…** shows you, for every plug-in the project names, what happens to it:

- **Verified compatible:** its settings are read and SandBox's effect was compared with VEGAS's own renders.
- **Compatible equivalent:** its settings are read and SandBox's version runs, but how close it is was not compared, or only for some settings.
- **Partial:** SandBox has an effect of the same kind, but reads its settings only in part or not at all, or it is only roughly alike.
- **Recognized but unavailable:** SandBox knows its name, and has nothing that does the same.
- **Untested or unknown:** it is in no list, so SandBox claims nothing.

Open a row for the details: what runs instead, which controls it has, why the plug-in itself does not run, and what the answer is based on. **Show** takes you to each place that uses it. Where the plug-in is only kept, **Put SandBox's … in Its Place…** puts an effect exactly where the plug-in sat in the chain, with a preview before you say yes. Its settings start at SandBox's own, because the plug-in's are not readable, so you will want to adjust them. **Take Out Again** undoes just that, even much later.

**Known Plug-ins** lists the ones SandBox has an entry for, such as NewBlue's collections and a number of VST effects. **Check a File** looks at one plug-in file you choose (`.ofx`, `.dll`, `.vst3`) and says what it is. It only reads the file's headers, on your computer: nothing is installed, run, kept or sent. **Copy Details** gives you a list you can put in a bug report, without file names or paths.

Some old NewBlue effects (Dream Glow, Motion Blur, Spin Blur) are in a project whose VEGAS renders show *nothing* of them, and Shear Energy showed up in only one of two renders. SandBox puts these four in the chain **switched off**, so the picture is VEGAS's; switch one on if you want to see it.

## Missing plug-ins

When an event's chain contains a plug-in SandBox does not have, there are two reasonable ways to render it, and VEGAS itself does the second. **Project Properties › Missing plug-ins** lets you choose per project:

- **Leave them out, keep the other effects** (SandBox's default): the missing effect is skipped and the rest of the chain still runs.
- **End the event's chain there, as VEGAS does**: nothing after the missing effect runs, which is what VEGAS shows when a plug-in is not installed.

SandBox never switches this by itself, because which one looks "right" depends on what you are trying to match.

## Re-evaluate Native Compatibility

SandBox gets better at VEGAS projects with every version, but a project you imported with an older version keeps what that version understood. **File › Re-evaluate Native Compatibility…** looks at what the project kept and offers what the current version can do with it now: native effects it has learned to render, masks it can apply, corrections to how earlier versions read some timings. Each part is listed and counted, and you can untick anything you do not want. With Live Preview on you see the result before deciding; **Cancel** puts everything back, and **Apply** is a single undo step. It never re-adds an effect you removed, never changes an effect or event you edited since the import, and offers nothing the second time. A few corrections need the original `.veg` again and ask for it.

## Rendering a project into itself (TEOX and "powers")

A classic recursive edit works like this: import a project, replace its media with a clip and render it, then replace the media with *that render* and render again, and again. Each generation (the "powers", like TEOX¹, TEOX², TEOX³) feeds on the one before, so any tiny timing error grows with every round. Since 0.2.8, SandBox reads its own renders where VEGAS reads them, and this was confirmed by testing three powers of one project against VEGAS:

- **Sound:** MP4 renders with AAC sound start with exactly 2112 samples of encoder silence and *say so* in the file, so the next generation starts reading at the same sample VEGAS would.
- **Picture:** places in the media that sit a fraction of a microsecond before a frame boundary show that frame, as VEGAS does.
- **Subclips:** a reversed or forward subclip that reads past the end of a shorter render shows black and plays nothing there, instead of wrapping round.

To do it yourself: render generation one, then in Project Media choose **Replace All N Entries…** (or Replace Media…) on the entries you want to feed back, pick the render, and render again. If you feed in a render made by **SandBox 0.2.7 or older**, its sound will be 44 ms late, because those renders did not state their start. Open that entry's **Media Properties** and set **Sound starts at sample** to `0`, or simply render generation one again with the current version.

Keep in mind that matching VEGAS's *timing* is not the same as matching every *pixel*: effects that SandBox draws differently from VEGAS (some legacy and NewBlue effects, for example) still look different, and those differences carry into later generations too.

## Known limits

- Some legacy VEGAS effects and third-party plug-ins (NewBlue and others) are kept as records, or drawn close to VEGAS but not exactly.
- What a third-party OFX or VST plug-in stored is kept and not read: SandBox's effect in its place starts at its own settings.
- An event's own Mute, Lock and Loop switches are not read from a `.veg` yet.
- Busses and the mixing console, Smart Zoom, video stabilization and scripting are not part of SandBox.
- SandBox cannot render MP3, WMV or AVI (see [Preview and render](preview-and-render.md#formats)).
- Media has to be on the computer you are editing on; SandBox never fetches it from anywhere else.
