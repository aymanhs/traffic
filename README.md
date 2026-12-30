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
4. Click vehicles to inspect and modify their properties
5. Right-click on the road to place hazards or deploy emergency vehicles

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

[Live Demo](https://aymanhs.github.io/traffic)


---

[← Back to aymanhs.github.io](https://aymanhs.github.io)
