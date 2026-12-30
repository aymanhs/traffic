# Traffic Simulator v2 - Section-Based Highway Design

## Overview
Refactor from fixed-lane-count highway to a **sections-based model** where each section can have different lane counts, entry rates, exit destinations, and lane mappings.

---

## 1. Data Structures

### Section Model
```js
{
  id: 0,                    // Section index in highway
  laneCount: 3,             // Number of lanes in this section
  length: 1000,             // Length of section (pixels or meters)
  
  // Lane routing: [0] = lane 0 goes to lane 0 of next section, etc.
  // null = lane exits here
  laneMappings: [0, 1, null],  // lane 0→0, 1→1, 2→exit
  
  type: 'entry' | 'main' | 'merge' | 'exit',
  
  // Entry configuration (for entry sections)
  entry: {
    rate: 1.4,              // vehicles/sec
    speed: 100,             // km/h spawn speed
    enabled: true
  },
  
  // Exit configuration
  exit: {
    enabled: true,
    lanes: [2]              // which lanes can exit (optional, inferred from laneMappings)
  },
  
  // Metrics
  stats: {
    entered: 0,
    exited: 0,
    currentVehicles: 0
  }
}

// Highway = Array of sections
const highway = [
  { id: 0, laneCount: 3, type: 'entry', entry: { rate: 1.4, speed: 100 }, laneMappings: [0, 1, 2], ... },
  { id: 1, laneCount: 2, type: 'main', laneMappings: [0, 1], ... },
  { id: 2, laneCount: 3, type: 'merge', laneMappings: [0, 1, 2], ... },
  { id: 3, laneCount: 2, type: 'exit', laneMappings: [null, null], ... }
]
```

### Vehicle Model Changes
```js
{
  x, y, speed, cruiseSpeed, lane,
  ...existing fields...
  
  // NEW: Routing intent
  targetExitId: 1,          // which exit this vehicle wants to reach
  targetExitLane: 0,        // which lane it needs to be in for that exit
  
  currentSectionId: 0       // which section vehicle is in
}
```

### Exit Definitions
```js
const exits = [
  { id: 0, name: "Downtown", targetPercentage: 40 },
  { id: 1, name: "Airport",  targetPercentage: 60 }
]
```

---

## 2. State Changes

### state.js
- Replace `LANE_COUNT` with `highway: Section[]`
- Add `exits: Exit[]` with percentages
- Add `exitStats: { [exitId]: count }`
- Vehicle state includes `targetExitId`

### Vehicle Spawn Logic
```
1. Pick random exit weighted by targetPercentage
2. Create vehicle at entry section, lane 0
3. Assign targetExitId
4. Calculate which lanes lead to that exit
```

### Vehicle Movement Logic
```
1. Normal movement/following (unchanged)
2. Lane decision:
   - Am I in a lane that leads to my target exit?
   - If not, prefer lanes that lead to target exit
   - Use existing courtesy/behavior logic
3. Section transitions:
   - Apply laneMappings to find next valid lane
   - If current lane has null mapping → vehicle exits
```

### Section Transitions
```
When vehicle reaches section boundary:
  nextLane = currentSection.laneMappings[currentLane]
  if (nextLane === null) {
    // Vehicle exits
    recordExit(vehicle.targetExitId)
    removeVehicle(vehicle)
  } else if (nextLane !== currentLane) {
    // Auto-transition to mapped lane (or queue/merge logic)
    vehicle.lane = nextLane
    vehicle.sectionId++
  }
```

---

## 3. Rendering Changes

### Canvas Coordinate System
- Currently: 3-lane highway spans full width
- Now: Each section can have different lane count
  - Lanes are centered in highway width
  - Lane width stays consistent
  - Section boundaries are visible (optional line)

```
Section 0 (3 lanes)     Section 1 (2 lanes)
│ 0 │ 1 │ 2 │          │  0  │  1  │
├───┴───┴───┤          ├─────┴─────┤
              Transition/merge zone
```

### Rendering Updates
1. **Vehicle positioning**: Use `vehicle.sectionId` to calculate section start/end
2. **Lane-to-pixel mapping**: Per-section lane width calculation
3. **Section boundaries**: Subtle lines or color transitions (optional)
4. **Heatmap**: Recalculate per section's lane count

---

## 4. UI Changes

### Control Panel Updates
1. **Entry/Exit configuration**
   - Add section selector (dropdown or tabs)
   - Per-section entry rate / spawn speed
   - Per-section exit lanes

2. **Exit percentages**
   - New section: "Exit Assignment"
   - Slider for each exit (must sum to 100%)
   - Realtime display of vehicles per exit

3. **Metrics enhancement**
   - Current: "Cars: 0 | Avg: 0 km/h | Crashes: 0 | Exited: 0"
   - Add per-exit stats: "Exit 0 (Downtown): 10 cars | Exit 1 (Airport): 15 cars"
   - Per-section entry/exit counters (nice-to-have)

---

## 5. Implementation Phases

### Phase 1: Data Model & Core Engine (Minimal Breaking Changes)
- [ ] Define Section model
- [ ] Convert highway from `LANE_COUNT` to `sections[]`
- [ ] Update vehicle spawn to pick targetExitId
- [ ] Implement laneMappings logic in movement
- [ ] Update vehicle removal on exit

**Validation**: Vehicles spawn, move, and exit correctly with new model

### Phase 2: Rendering
- [ ] Update canvas coordinate system to handle variable lanes
- [ ] Render sections with different lane counts
- [ ] Update heatmap/coloring logic

**Validation**: Visual rendering matches section definitions

### Phase 3: UI Controls
- [ ] Add exit percentage sliders
- [ ] Add per-section configuration UI
- [ ] Add exit assignment metrics

**Validation**: UI reflects state, changes affect spawning

### Phase 4: Polish (Optional)
- [ ] Smooth lane transitions between sections
- [ ] Section boundary visualization
- [ ] Per-section entry/exit detailed stats

---

## 6. Example Highway Configuration

```js
const highway = [
  // Entry section: 3 lanes, spawn at lane 0
  {
    id: 0,
    laneCount: 3,
    length: 1500,
    type: 'entry',
    entry: { rate: 1.4, speed: 100, enabled: true },
    laneMappings: [0, 1, 2]  // All lanes continue
  },
  
  // Main: 2 lanes, lanes 1,2 merge to 0
  {
    id: 1,
    laneCount: 2,
    length: 2000,
    type: 'main',
    laneMappings: [0, 0]  // Merge from 2-lane to 1-lane effectively? Or still 2?
  },
  
  // Merge: Back to 3 lanes from on-ramp
  {
    id: 2,
    laneCount: 3,
    length: 1500,
    type: 'merge',
    laneMappings: [0, 1, 2]
  },
  
  // Exit: 2 lanes, both exit
  {
    id: 3,
    laneCount: 2,
    length: 1000,
    type: 'exit',
    laneMappings: [null, null]  // Both lanes exit
  }
]

const exits = [
  { id: 0, name: "Downtown", targetPercentage: 40 },
  { id: 1, name: "Airport", targetPercentage: 60 }
]
```

---

## 7. Open Questions / Decisions Needed

1. **Lane merging zones**: When going from 2→3 lanes, is there a "merge" section, or instant?
2. **Multi-exit mapping**: Can a single section have multiple exits? (Probably v2 feature)
3. **Lane-specific entry**: Can entry sections spawn in multiple lanes, or always lane 0?
4. **Lane-change urgency**: How aggressive should vehicles be about reaching their exit lane?
5. **Section length**: Fixed or variable per section?

---

## 8. Migration Strategy

### Minimal code changes to existing files
- **state.js**: New highway/exits structure (breaking)
- **vehicle.js**: Add targetExitId field (additive)
- **simulation.js**: Update spawn/movement logic (breaking)
- **rendering.js**: Update lane-to-pixel calc (breaking)
- **controls.js**: Add new UI sections (additive)

**Recommendation**: Create on a feature branch, then merge once Phase 1 passes validation.
