# Ayman's Sheikh Khalifa Highway Simulator

A real-time traffic flow simulator that models vehicle behavior on a multi-lane highway. Watch how different driver archetypes, traffic conditions, and road incidents affect throughput and congestion patterns.

## Features

- **Interactive Simulation**: Play/pause and control traffic flow in real-time
- **Driver Archetypes**: Simulate realistic driver behaviors including:
  - Normal drivers
  - Middle campers (lane hogs)
  - Flushers (aggressive drivers with high beams)
  - Distracted drivers
  - Late exiters
  - Straddlers (lane occupants)
  - Trucks
  - Emergency vehicles

- **Traffic Control**: Adjust spawn rates, merge rates, and vehicle mix to study different scenarios
- **Road Hazards**: Place wrecks, obstructions, and lane closures to observe impact on traffic flow
- **Metrics & Analytics**: Track throughput, average speed, crashes, and completed trip statistics
- **Heatmap Visualization**: View speed distribution across the highway with color-coded borders
- **Vehicle Inspector**: Click vehicles to inspect and modify their behavior in real-time
- **3D Chase Camera**: Optional Three.js view of the selected vehicle, using the same simulation positions, lanes, ramps, hazards, and vehicle colors

## Usage

1. Open `index.html` in a desktop browser
2. Use the toolbar buttons to:
   - **Play/Pause**: Control simulation
   - **Heatmap**: Toggle between vehicle type and speed visualization
   - **Camera**: Switch between vehicle tracking and free camera
   - **Refill**: Replenish vehicles on the highway
   - **Ideal Traffic**: Enable cooperative driver mode
   - **Clear/Crashes**: Remove vehicles or incidents

3. Adjust traffic parameters on the left panel to study different scenarios
4. Click vehicles to inspect and modify their properties. Cruise speed can be set from 0 to 160 km/h in 1 km/h steps for any vehicle; highway traffic gradually slows toward the selected speed.
5. Right-click on the road to place hazards or deploy emergency vehicles
6. Under **Entries, exits and destinations**, expand an entry or exit accordion to set its inflow rate, average/maximum speeds, and destination weight. Clicking its ramp or label on the road opens the matching accordion; clicking the road's starting edge opens the main entry. Destination weights express relative demand, including road end: 2 is twice as likely as 1; zero disables a destination. Percentages update automatically without needing to total 100 manually. At least one weight must be positive. The main entry rate remains under **Traffic flow**. Entry speeds govern arrival and merging, not highway cruising; exit speeds govern the off-ramp. Apply settings to future arrivals, or refill to assign new destinations to traffic across the highway.

Every traffic vehicle receives a destination, shown in the inspector. Exits less than 220 m ahead of its entry point are excluded; remaining weights are normalized. If no positive destination remains, it travels to the road end. Changing a driver's archetype keeps its destination; late exiters simply start moving over later.

The **Entries, exits and destinations** section starts collapsed to keep vehicle settings easy to reach. Click its heading to expand or collapse it; selecting a ramp on the road or creating one automatically opens the section and its matching accordion.

Opening an entry/exit accordion or editing its settings centers the road camera on that location and disables vehicle following. Ramp surfaces and vehicle paths share meter-based geometry, so they stay aligned at different zoom levels.

Right-click the highway and choose **Add entry here** / **Add exit here** to create a ramp at the clicked position, rounded to the nearest meter (0.085–9.915 km, at least 85 m apart). Its settings accordion opens automatically. Delete a ramp inside its accordion; the main entry and road end stay fixed. Adding/deleting applies any valid pending settings first. Deleting an exit sends its assigned highway cars and destination weight to road end. Cars already exiting or merging finish on their original ramps. Ramp edits last until the page is reloaded.

## Project Structure

- `index.html` - Main application UI
- `js/state.js` - Application state management
- `js/vehicle.js` - Vehicle object and behavior logic
- `js/simulation.js` - Core traffic simulation engine
- `js/controls.js` - UI controls and interactions
- `js/rendering.js` - Canvas rendering and visualization
- `styles.css` - Application styling

## Requirements

Desktop browser with HTML5 Canvas support (requires larger screen)

For 3D, serve the project over HTTP (for example `python3 -m http.server 8000`, then open `http://localhost:8000`) or use the live site. Select a vehicle and click the **3D follow camera** toolbar button. The chase view appears to the right of the zoomed top-down road in a 50/50 split; closing 3D restores the road to full width. Drag to orbit around the followed car and scroll to zoom; your angle and distance stay with it as it moves. Click another car in either view to switch targets and reset the chase angle. Pausing, editing vehicles, and ramp/hazard changes affect both views. The view closes when the selected car departs or is removed. WebGL2 is required; initialization failures are reported without stopping the 2D simulation.

Use **Speed labels** in the 3D view to show or hide km/h labels above nearby cars. Double-click the view or press **Reset camera** to return behind the followed vehicle at the default zoom.

Three.js 0.188.0 is vendored in `vendor/three` with its MIT license, so 3D needs no CDN or build step.

[Live Demo](https://aymanhs.github.io/traffic)


---

[← Back to aymanhs.github.io](https://aymanhs.github.io)
