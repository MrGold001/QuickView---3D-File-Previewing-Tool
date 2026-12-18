# QuickLook

QuickLook is a browser-based 3D model viewer and print preparation tool. Inspect dimensions and geometry, check a printer’s build volume, and prepare a copy for Bambu Studio. Models open locally in your browser.

[Open QuickLook](https://quicklook-3d-preview.bloomygull65536.chatgpt.site/)

![QuickLook previewing the built-in Twist Study model beside the Smart Inspector](docs/quicklook-preview.png)

## Features

| Area | What you can do |
| --- | --- |
| Preview | Open STL, 3MF, OBJ, GLB and glTF files. Orbit, zoom, use the orientation cube, or switch between perspective and orthographic cameras. |
| Inspect | Review dimensions, volume, open edges, non-manifold geometry and disconnected components. Check fit against the A1 Mini’s 180 × 180 × 180 mm build volume or select another printer. |
| Measure and compare | Snap distance and angle measurements to mesh features, inspect cross-sections, and compare models side by side or before and after a change. |
| Prepare and export | Move, rotate, scale or place a model on the build plate. Preview removal of duplicate or zero-area faces. Export modified STL or 3MF copies, PNG screenshots and inspection reports. |
| Personalize | Customize the sidebar, shortcuts, light or dark appearance, interface size and settings presets. Reopen or star recent models in the current browser. |

## Run locally

Use Node.js 22.12 or later and a current browser with WebGL 2.

```sh
git clone https://github.com/MrGold001/QuickView---3D-File-Previewing-Tool.git
cd QuickView---3D-File-Previewing-Tool
npm ci
npm run dev
```

Open the URL Vite prints. The dashboard includes three sample models.

```sh
npm run build
npm run preview
```

The build produces static assets and a service worker in `dist/`. It also builds the production Worker entry point at `dist/server/index.js` for hosts that support the Worker’s Fetch API. The Vite preview serves the static build. The optional crash-report endpoint runs with the production Worker.

## Use QuickLook

1. **Open a model.** Drop a file on the window or select **Open files**. For glTF, include any referenced local buffers and textures. For OBJ materials, select the MTL file and the referenced textures too.
2. **Check the units.** QuickLook uses embedded 3MF units and the glTF meter convention. For unitless STL and OBJ, confirm the source unit or set an assumption in Settings. Display units only change how readouts are shown.
3. **Inspect and measure.** Open **Smart Inspector** to review dimensions and build-volume fit. Select a geometry warning to see the affected area when a highlight is available. The checks are preliminary and cannot guarantee printability.
4. **Open in Bambu Studio.** Use the handoff button to download the original or an available prepared copy, then import it in Bambu Studio. Direct opening is available when a compatible native host provides the integration.

Use **Space** to toggle preview, **←** and **→** to switch files, **/** for All Tools, and **Escape** to dismiss the active tool or preview. With Blender-style navigation, middle-drag to orbit, Shift + middle-drag to pan, and scroll to zoom. On touchscreens, drag with one finger to orbit and use two fingers to pan or zoom.

Choose **Settings → Appearance → Interface size** for larger controls and text. Choose **Settings → General → Install QuickLook** for home screen or desktop installation instructions. Supported browsers can open the installed app offline after the first load.

## Edit with ChatGPT or Claude

1. Open a model with confirmed source units. Choose **Ask AI**, select **ChatGPT** or **Claude**, and pick **Edit model placement or scale**.
2. Describe the change, copy the prompt, and open the assistant. Paste the prompt into your chat.
3. Paste the JSON reply into QuickLook and choose **Review edit** to check the resulting dimensions, position, rotation, scale, and build-volume fit.
4. Choose **Apply edit** to update the preview. Use **Undo** to revert it or export a modified copy.

The assistant can suggest rotation, movement, uniform scaling and dropping to the build plate. QuickLook applies the approved changes locally. Your model file stays on your device.

## Data and privacy

QuickLook processes models locally. Recent models and preferences are stored in the browser. The **Ask AI** tool lets you review and copy a text prompt before opening a provider. Sharing the prompt is a separate choice. On installations with the production Worker, **Send crash reports** in General settings controls whether QuickLook submits error categories and bundled code locations. The report payload contains no model files, filenames, account identifiers or cookies.
