const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");

function simulation() {
  const context = vm.createContext({
    ROAD_LENGTH: 10000,
    EXITS: [{ position: 8800 }],
    ON_RAMPS: [{ position: 2250 }],
    CAR_DRAW_SCALE: 1.45,
    MAX_TRUCK_LENGTH: 18,
    RAMP_LENGTH: 85,
    RUBBERNECK_RADIUS: 75,
    ui: { spawnRate: { value: 0 }, rampRate: { value: 0 }, lookAhead: { value: 250 }, trucks: { value: 12 } },
    syncInspector() {}
  });
  vm.runInContext(readFileSync(join(__dirname, "../js/vehicle.js"), "utf8"), context);
  vm.runInContext(readFileSync(join(__dirname, "../js/simulation.js"), "utf8"), context);
  context.Vehicle = vm.runInContext("Vehicle", context);
  context.simulation = vm.runInContext("simulation", context);
  context.simulation.entrySettings.slice(1).forEach((entry) => { entry.rate = 0; });
  return context;
}

test("closure resizing validates boundaries and clears vehicles from new sections", () => {
  const sim = simulation();
  const road = sim.simulation;
  const car = sim.Vehicle.create(800, "normal", 2);
  road.vehicles = [car];
  assert.equal(road.addHazard("closure", 1000, 1100, 2), true);
  const hazard = road.hazards[0];
  assert.equal(road.resizeClosure(hazard.id, 900, 1200), true);
  assert.deepEqual([hazard.start, hazard.end], [900, 1200]);
  assert.equal(road.resizeClosure(hazard.id, -1, 1200), false);
  assert.equal(road.resizeClosure(hazard.id, 900, 905), false);
  assert.equal(road.resizeClosure(hazard.id, 900, 10001), false);
  assert.deepEqual([hazard.start, hazard.end], [900, 1200]);
  assert.ok(road.vehicles.includes(car), "invalid resize must not remove vehicles");
  assert.equal(road.resizeClosure(hazard.id, 700, 1200), true);
  assert.equal(road.vehicles.includes(car), false);
  assert.equal(road.resizeClosure(hazard.id, 1050, 1100), true);
  assert.deepEqual([hazard.start, hazard.end], [1050, 1100]);
});

test("destination weights include road end and exclude exits behind an entry", () => {
  const sim = simulation();
  const road = sim.simulation;
  const car = sim.Vehicle.create(0, "normal", 0);
  road.destinationWeights = [100, 0];
  road.assignDestination(car, 0);
  assert.equal(car.targetExitS, 8800);
  const exitSpeed = car.exitSpeed;
  road.exitSettings[0].averageSpeed = 20;
  assert.equal(car.exitSpeed, exitSpeed);
  road.assignDestination(car, 8700);
  assert.equal(car.targetExitS, null);
  road.destinationWeights = [0, 100];
  road.assignDestination(car, 0);
  assert.equal(car.targetExitS, null);
  road.destinationWeights = [50, 50];
  vm.runInContext("Math.random = () => 0.75", sim);
  road.assignDestination(car, 0);
  assert.equal(car.targetExitS, null);
});

test("adding ramps keeps positions, profiles, weights and inflow clocks aligned", () => {
  const sim = simulation();
  const road = sim.simulation;
  road.destinationWeights = [2, 1];
  road.entryAccums[0] = 0.6;
  const originalEntry = road.entrySettings[1];
  const originalExit = road.exitSettings[0];
  assert.equal(road.addRoute(false, 1000), true);
  assert.equal(road.addRoute(true, 5000), true);
  assert.deepEqual(Array.from(sim.ON_RAMPS, (route) => route.position), [1000, 2250]);
  assert.equal(road.entrySettings[2], originalEntry);
  assert.deepEqual(Array.from(road.entryAccums), [0, 0.6]);
  assert.deepEqual(Array.from(sim.EXITS, (route) => route.position), [5000, 8800]);
  assert.equal(road.exitSettings[1], originalExit);
  assert.deepEqual(Array.from(road.destinationWeights), [10, 2, 1]);
  road.idealTraffic = true;
  road.spawnOnRampCar(0);
  assert.equal(road.vehicles[0].mergeStartS, 1000 - 85 * 0.65);
  assert.equal(road.vehicles[0].entrySpeed, 72 / 3.6);
  road.destinationWeights = [1, 0, 0];
  road.assignDestination(road.vehicles[0], 1000);
  assert.equal(road.vehicles[0].targetExitS, 5000);
  assert.equal(road.addRoute(true, 9300), true);
  assert.deepEqual(Array.from(sim.EXITS, (route) => route.position), [5000, 8800, 9300]);
  assert.deepEqual(Array.from(road.destinationWeights), [1, 0, 10, 0]);
});

test("invalid ramp additions leave the road unchanged", () => {
  const sim = simulation();
  for (const position of [NaN, Infinity, 0, 84, 9916, 10000, 2250, 2240, 8800]) {
    assert.equal(sim.simulation.addRoute(true, position), false);
    assert.equal(sim.EXITS.length, 1);
    assert.equal(sim.simulation.destinationWeights.length, 2);
  }
  assert.equal(sim.simulation.addRoute(false, 85), true);
  assert.equal(sim.simulation.addRoute(true, 9915), true);
});

test("deleting ramps preserves active journeys and supports a road without ramps", () => {
  const sim = simulation();
  const road = sim.simulation;
  const waiting = sim.Vehicle.create(8500, "normal", 0);
  const exiting = sim.Vehicle.create(8800, "normal", 0);
  const merging = sim.Vehicle.create(2220, "normal", 0, true);
  road.destinationWeights = [100, 0];
  road.assignDestination(waiting, 0);
  road.assignDestination(exiting, 0);
  exiting.exiting = true;
  exiting.exitStartS = 8775;
  road.vehicles = [waiting, exiting, merging];
  const capturedSpeed = exiting.exitSpeed;
  assert.equal(road.removeRoute(true, 1), false);
  assert.equal(road.removeRoute(true, 0), true);
  assert.equal(waiting.targetExitS, null);
  assert.equal(waiting.exitSpeed, undefined);
  assert.equal(exiting.targetExitS, 8800);
  assert.equal(exiting.exitSpeed, capturedSpeed);
  assert.deepEqual(Array.from(road.destinationWeights), [100]);
  assert.equal(road.removeRoute(false, 0), true);
  assert.equal(merging.merging, true);
  assert.equal(road.entrySettings.length, 1);
  assert.equal(road.entryAccums.length, 0);
  road.assignDestination(waiting, 0);
  assert.equal(waiting.targetExitS, null);
  road.spawnOnRampCar();
  assert.equal(road.vehicles.length, 3);
  for (let i = 0; i < 600 && road.vehicles.includes(exiting); i++) road.step(1 / 60);
  assert.equal(road.vehicles.includes(exiting), false);
  assert.equal(road.exitedCount, 1);
  assert.equal(waiting.targetExitS, null);
  assert.equal(road.addRoute(true, 5000), true);
  assert.equal(road.addRoute(false, 6000), true);
  assert.deepEqual(Array.from(road.destinationWeights), [10, 100]);
});

test("each entry has an independent inflow clock and speed profile", () => {
  const sim = simulation();
  const road = sim.simulation;
  sim.ON_RAMPS.push({ position: 4550 });
  road.entrySettings.push({ rate: 0, averageSpeed: 50, maxSpeed: 60 });
  road.entryAccums.push(0);
  road.entrySettings[1] = { rate: 2, averageSpeed: 30, maxSpeed: 40 };
  road.idealTraffic = true;
  road.destinationWeights = [100, 0];
  road.step(0.5);
  assert.equal(road.vehicles.length, 1);
  const car = road.vehicles[0];
  assert.equal(car.targetExitS, 8800);
  assert.ok(car.speed <= sim.kmh(40));
  assert.equal(car.entrySpeed, sim.kmh(30));
  assert.equal(road.entryAccums[1], 0);
  road.vehicles = [];
  road.spawnOnRampCar(1);
  assert.equal(road.vehicles[0].entrySpeed, sim.kmh(50));
});

test("ordinary drivers take assigned exits with the configured ramp speed", () => {
  const sim = simulation();
  const road = sim.simulation;
  road.exitSettings[0] = { averageSpeed: 20, maxSpeed: 25 };
  const car = sim.Vehicle.create(8770, "normal", 1, false, true);
  car.targetExitS = 8800;
  car.speed = car.cruiseSpeed = sim.kmh(60);
  road.vehicles = [car];
  for (let i = 0; i < 1800 && !car.exiting; i++) road.step(1 / 60);
  assert.equal(car.exiting, true);
  assert.equal(car.lane, 0);
  assert.ok(car.speed <= sim.kmh(25));
  for (let i = 0; i < 1800 && road.vehicles.includes(car); i++) road.step(1 / 60);
  assert.equal(road.exitedCount, 1);
  assert.ok(car.speed <= sim.kmh(25));
});

test("ideal refill distributes trucks and gives each lane its own cruising speed", () => {
  const sim = simulation();
  const road = sim.simulation;
  road.idealTraffic = true;
  assert.equal(road.prefillHighway(260), 260);
  assert.equal(road.vehicles.length, 260);
  assert.equal(road.vehicles.filter((car) => car.archetype === "truck").length, 31);
  for (const car of road.vehicles) {
    assert.ok(car.archetype === "normal" || car.archetype === "truck");
    assert.equal(car.courtesy, 100);
    if (car.archetype === "truck") assert.equal(car.lane, 0);
    const speed = 80 + 20 * car.lane;
    assert.ok(car.cruiseSpeed * 3.6 >= speed - 2 && car.cruiseSpeed * 3.6 <= speed + 2);
    assert.equal(car.speed, car.cruiseSpeed);
    if (car.archetype === "truck") assert.equal(car.headway, 1.6);
    else assert.ok(car.headway >= 1.15 && car.headway <= 1.25);
    assert.equal(car.preferredLane, car.lane);
  }
  for (const lane of [0, 1, 2]) {
    const cars = road.vehicles.filter((car) => car.lane === lane);
    assert.ok(cars.length >= 86 && cars.length <= 87);
    const gaps = cars.slice(1).map((car, index) => cars[index].position - car.position);
    const spacing = (10000 - 180) / cars.length;
    assert.ok(gaps.every((gap) => Math.abs(gap - spacing) < 3.01));
  }
});

test("ideal mode applies to new arrivals, preserves incidents and can be switched off", () => {
  const sim = simulation();
  const road = sim.simulation;
  const wreck = sim.Vehicle.createWreck(5000, 1);
  road.vehicles = [wreck];
  road.addHazard("closure", 3000, 3500, 2);
  road.idealTraffic = true;
  const placed = road.prefillHighway(260);
  assert.ok(placed < 260);
  assert.ok(road.vehicles.includes(wreck));
  assert.equal(road.hazards.length, 1);
  assert.ok(road.vehicles.filter((car) => !car.crashed).every((car) =>
    car.archetype === "normal" || car.archetype === "truck"));
  road.vehicles = [];
  sim.ui.trucks.value = 0;
  road.spawnMainCar();
  road.spawnOnRampCar();
  assert.equal(road.vehicles.length, 2);
  assert.ok(road.vehicles.every((car) => car.archetype === "normal" &&
    Math.abs(car.cruiseSpeed * 3.6 - (80 + 20 * car.preferredLane)) <= 2));
  assert.equal(road.vehicles.find((car) => car.merging).speed, sim.kmh(72));
  vm.runInContext("Math.random = () => 0.05", sim);
  sim.ui.trucks.value = 12;
  road.idealTraffic = false;
  assert.equal(road.pickArchetype(), "truck");
});

test("truck percentage applies to ideal refills and both types of new arrival", () => {
  const sim = simulation();
  const road = sim.simulation;
  road.idealTraffic = true;
  for (const percent of [0, 30]) {
    sim.ui.trucks.value = percent;
    road.prefillHighway(300);
    assert.equal(road.vehicles.filter((car) => car.archetype === "truck").length, percent * 3);
    assert.ok(road.vehicles.filter((car) => car.archetype === "truck").every((car) => car.lane === 0));
  }
  vm.runInContext("Math.random = () => 0.1", sim);
  sim.ui.trucks.value = 12;
  road.vehicles = [];
  road.spawnMainCar();
  road.spawnOnRampCar();
  assert.ok(road.vehicles.every((car) => car.archetype === "truck" && car.preferredLane === 0));
  assert.equal(road.vehicles.length, 2);
  sim.ui.trucks.value = 0;
  assert.equal(road.pickArchetype(), "normal");
});

test("ordinary drivers associate higher preferred lanes with higher cruise speeds in both modes", () => {
  const sim = simulation();
  for (const ideal of [false, true]) {
    for (const lane of [0, 1, 2]) {
      const car = sim.Vehicle.create(0, "normal", lane, false, ideal);
      assert.equal(car.preferredLane, lane);
      assert.ok(Math.abs(car.cruiseSpeed * 3.6 - (80 + 20 * lane)) <= 2);
    }
  }
  vm.runInContext("Math.random = () => 0.9", sim);
  const rampCar = sim.Vehicle.create(0, "normal", 0, true, true);
  assert.equal(rampCar.preferredLane, 2);
  sim.simulation.vehicles = [rampCar];
  rampCar.merging = false;
  sim.simulation.step(1 / 60);
  assert.equal(rampCar.targetLane, 1);
});

test("a normal driver completes an overtake before returning to the preferred lane", () => {
  const sim = simulation();
  const road = sim.simulation;
  const leader = sim.Vehicle.create(1040, "normal", 1, false, true);
  const car = sim.Vehicle.create(1000, "normal", 1, false, true);
  leader.cruiseSpeed = leader.speed = sim.kmh(80);
  car.cruiseSpeed = car.speed = sim.kmh(100);
  road.vehicles = [leader, car];

  for (let i = 0; i < 180; i++) road.step(1 / 60);
  assert.ok(car.lane > 1.99, "the driver should finish moving into the passing lane");
  assert.equal(car.targetLane, 2, "the driver must not return before passing the leader");

  for (let i = 0; i < 1800; i++) road.step(1 / 60);
  assert.ok(car.position - car.footprint > leader.position, "the driver should pass the leader");
  assert.ok(Math.abs(car.lane - 1) < 0.02, "the driver should return once safely clear");
  assert.equal(road.crashCount, 0);
});

test("a driver can abandon a pass if the leader pulls away", () => {
  const sim = simulation();
  const road = sim.simulation;
  const leader = sim.Vehicle.create(1040, "normal", 1, false, true);
  const car = sim.Vehicle.create(1000, "normal", 1, false, true);
  leader.cruiseSpeed = leader.speed = sim.kmh(80);
  car.cruiseSpeed = car.speed = sim.kmh(100);
  road.vehicles = [leader, car];
  for (let i = 0; i < 180; i++) road.step(1 / 60);
  leader.cruiseSpeed = leader.speed = sim.kmh(140);
  for (let i = 0; i < 600; i++) road.step(1 / 60);
  assert.ok(Math.abs(car.lane - 1) < 0.02);
  assert.equal(road.crashCount, 0);
});

test("one slow driver delays following ideal traffic", () => {
  const sim = simulation();
  const road = sim.simulation;
  road.idealTraffic = true;
  road.prefillHighway(260);
  const lane = road.vehicles.filter((car) => car.lane === 2);
  const slow = lane[40];
  const follower = lane[41];
  slow.cruiseSpeed = sim.kmh(60);
  slow.setSpeed(slow.cruiseSpeed);
  for (let i = 0; i < 900; i++) road.step(1 / 60);
  assert.ok(follower.delaySec > 1, "the following driver should be delayed");
  assert.equal(road.crashCount, 0);
});

test("flushers pass a slower vehicle between lanes and return after clearing it", () => {
  const sim = simulation();
  const leader = sim.Vehicle.create(1040, "normal", 2);
  const flusher = sim.Vehicle.create(1000, "flusher", 2);
  leader.cruiseSpeed = leader.speed = sim.kmh(65);
  flusher.cruiseSpeed = flusher.speed = sim.kmh(140);
  sim.simulation.vehicles = [leader, flusher];

  let filtered = false;
  for (let i = 0; i < 1800; i++) {
    sim.simulation.step(1 / 60);
    if (Math.abs(flusher.lane - 1.5) < 0.02) filtered = true;
  }
  assert.ok(filtered, "flusher should enter the divider");
  assert.ok(flusher.position - flusher.footprint > leader.position, "flusher should pass the leader");
  assert.ok(Math.abs(flusher.lane - 2) < 0.02, "flusher should return to its preferred lane");
  assert.equal(flusher.crashed, false);
  assert.equal(leader.crashed, false);
});

test("flushers continue between two slow lanes until they can safely merge back", () => {
  const sim = simulation();
  const slowHigh = sim.Vehicle.create(1040, "normal", 2);
  const slowMiddle = sim.Vehicle.create(1040, "normal", 1);
  const flusher = sim.Vehicle.create(1000, "flusher", 2);
  slowHigh.cruiseSpeed = slowHigh.speed = sim.kmh(65);
  slowMiddle.cruiseSpeed = slowMiddle.speed = sim.kmh(65);
  flusher.cruiseSpeed = flusher.speed = sim.kmh(140);
  sim.simulation.vehicles = [slowHigh, slowMiddle, flusher];

  for (let i = 0; i < 1800; i++) sim.simulation.step(1 / 60);
  assert.ok(flusher.position - flusher.footprint > slowHigh.position);
  assert.ok(flusher.position - flusher.footprint > slowMiddle.position);
  assert.ok(Math.abs(flusher.lane - 2) < 0.02);
  assert.ok(sim.simulation.vehicles.every((car) => !car.crashed));
});

test("divider clearance does not allow passing through trucks or straddlers", () => {
  const sim = simulation();
  const flusher = sim.Vehicle.create(1000, "flusher", 1.5);
  for (const archetype of ["normal", "truck", "straddler"]) {
    const leader = sim.Vehicle.create(1010, archetype, 2);
    sim.simulation.vehicles = [leader, flusher];
    assert.equal(sim.simulation.findLeader(1) === leader, archetype !== "normal", archetype);
  }
});

test("flusher cruise speeds exceed the 120 km/h highway limit", () => {
  const sim = simulation();
  for (let i = 0; i < 100; i++) {
    const flusher = sim.Vehicle.create(0, "flusher", 2);
    assert.ok(flusher.cruiseSpeed * 3.6 > 120);
  }
});

test("wrecks remain stationary beyond the former timeout and survive a refill", () => {
  const sim = simulation();
  const front = sim.Vehicle.create(1020, "normal", 2);
  const wreck = sim.Vehicle.create(1010, "normal", 2);
  const beyondEnd = sim.Vehicle.create(10030, "normal", 1);
  wreck.crashed = true;
  beyondEnd.crashed = true;
  sim.simulation.vehicles = [front, wreck, beyondEnd];
  for (let i = 0; i < 3600; i++) sim.simulation.step(1 / 60);
  assert.ok(sim.simulation.vehicles.includes(wreck));
  assert.ok(sim.simulation.vehicles.includes(beyondEnd));
  assert.equal(wreck.position, 1010);
  sim.simulation.prefillHighway(0);
  assert.ok(sim.simulation.vehicles.includes(wreck));
  assert.ok(sim.simulation.vehicles.includes(beyondEnd));
});

test("emergency vehicles are manually constructed and traffic yields to them", () => {
  const sim = simulation();
  const emergency = sim.Vehicle.createEmergency(1000, 2, "fire");
  const car = sim.Vehicle.create(1040, "normal", 2);
  car.speed = car.cruiseSpeed = sim.kmh(40);
  sim.simulation.vehicles = [car, emergency];
  assert.equal(emergency.speed, 0);
  assert.equal(emergency.length, 9);
  for (let i = 0; i < 120; i++) sim.simulation.step(1 / 60);
  assert.ok(car.lane < 2, "traffic should move aside");
  assert.ok(emergency.position > 1000, "emergency vehicle should advance");
  assert.equal(emergency.crashed, false);
});

test("manually placed wrecks stay stopped until cleared", () => {
  const sim = simulation();
  const wreck = sim.Vehicle.createWreck(1000, 1);
  sim.simulation.vehicles = [wreck];
  sim.simulation.step(1);
  assert.equal(wreck.position, 1000);
  assert.equal(wreck.trip.stoppedTime, 1);
  wreck.toggleWreck();
  assert.equal(wreck.crashed, false);
  sim.simulation.step(1);
  assert.ok(wreck.position > 1000);
});

test("changing a vehicle's archetype preserves its destination", () => {
  const sim = simulation();
  const vehicle = sim.Vehicle.createEmergency(1000, 2, "fire");
  vehicle.targetExitS = 8800;
  vehicle.setArchetype("truck");
  assert.equal(vehicle.length, 15);
  assert.equal(vehicle.preferredLane, 0);
  assert.equal(vehicle.emergencyType, undefined);
  vehicle.setArchetype("lateExiter");
  assert.equal(vehicle.length, 4.5);
  assert.equal(vehicle.targetExitS, 8800);
  vehicle.setArchetype("straddler");
  assert.equal(vehicle.targetExitS, 8800);
  assert.equal(vehicle.targetLane, 1.5);
});

test("a blocked truck moves back toward its preferred lane one lane at a time", () => {
  const sim = simulation();
  const leader = sim.Vehicle.create(1035, "normal", 2);
  const truck = sim.Vehicle.create(1000, "truck", 2);
  leader.cruiseSpeed = leader.speed = sim.kmh(40);
  truck.cruiseSpeed = truck.speed = sim.kmh(80);
  sim.simulation.vehicles = [leader, truck];
  sim.simulation.step(1 / 60);
  assert.equal(truck.targetLane, 1);
  for (let i = 0; i < 360; i++) sim.simulation.step(1 / 60);
  assert.ok(Math.abs(truck.lane) < 0.02);
  assert.equal(truck.crashed, false);
});

test("a truck waits when the next lane is occupied", () => {
  const sim = simulation();
  const truck = sim.Vehicle.create(1000, "truck", 2);
  const blocker = sim.Vehicle.create(1000, "normal", 1);
  truck.speed = blocker.speed = 0;
  sim.simulation.vehicles = [truck, blocker];
  sim.simulation.step(1 / 60);
  assert.equal(truck.lane, 2);
  assert.equal(truck.targetLane, 2);
});

test("trip statistics track distance, peak speed and time stopped, including wrecks", () => {
  const sim = simulation();
  const car = sim.Vehicle.create(1000, "normal", 0);
  car.speed = car.cruiseSpeed = car.trip.maxSpeed = 10;
  sim.simulation.vehicles = [car];
  sim.simulation.step(1);
  sim.simulation.step(1);
  car.crashed = true;
  sim.simulation.step(1);
  sim.simulation.step(1);
  assert.equal(car.trip.time, 4);
  assert.equal(car.trip.distance, 20);
  assert.equal(car.trip.maxSpeed, 10);
  assert.equal(car.trip.stoppedTime, 2);
  assert.equal(car.trip.distance / car.trip.time * 3.6, 18);
});

test("completed trip averages include both departure routes and the final simulation step", () => {
  const sim = simulation();
  const highway = sim.Vehicle.create(10020, "normal", 0);
  highway.speed = highway.cruiseSpeed = highway.trip.maxSpeed = 10;
  const exit = sim.Vehicle.create(8000, "normal", 2);
  exit.speed = exit.trip.maxSpeed = 20;
  exit.exiting = true;
  exit.exitStartS = exit.position - 90;
  sim.simulation.vehicles = [highway, exit];
  sim.simulation.step(1);
  assert.equal(sim.simulation.completedCount, 2);
  assert.equal(sim.simulation.exitedCount, 1);
  assert.equal(sim.simulation.vehicles.length, 0);
  assert.equal(highway.trip.time, 1);
  assert.equal(exit.trip.time, 1);
  assert.equal(sim.simulation.completedTripStats.timeSum, 2);
  assert.equal(sim.simulation.completedTripStats.avgSpeedSum, highway.trip.distance + exit.trip.distance);
  assert.equal(sim.simulation.completedTripStats.maxSpeedSum, 30);
  assert.equal(sim.simulation.completedTripStats.stoppedSum, 0);
  sim.simulation.step(1);
  assert.equal(sim.simulation.completedCount, 2);
});

test("stopped time counts speeds below one km/h but not at the threshold", () => {
  const sim = simulation();
  const car = sim.Vehicle.create(1000, "normal", 0);
  car.speed = car.cruiseSpeed = sim.kmh(0.9);
  sim.simulation.vehicles = [car];
  sim.simulation.step(1);
  car.speed = car.cruiseSpeed = sim.kmh(1);
  sim.simulation.step(1);
  assert.equal(car.trip.stoppedTime, 1);
});

test("lane changes account for vehicles closing from either direction", () => {
  const sim = simulation();
  const car = sim.Vehicle.create(1000, "normal", 2);
  const other = sim.Vehicle.create(1040, "normal", 1);
  car.speed = 35;
  other.speed = 10;
  sim.simulation.vehicles = [other, car];
  assert.equal(sim.simulation.hasSweepSpace(1, 1, false), false);
  other.speed = 35;
  assert.equal(sim.simulation.hasSweepSpace(1, 1, false), true);

  other.position = 960;
  car.speed = 10;
  other.speed = 35;
  sim.simulation.vehicles = [car, other];
  assert.equal(sim.simulation.hasSweepSpace(0, 1, false), false);
  other.speed = 10;
  assert.equal(sim.simulation.hasSweepSpace(0, 1, false), true);
});

test("drivers brake early when closing quickly on a slower leader", () => {
  const sim = simulation();
  const leader = sim.Vehicle.create(1070, "normal", 2);
  const car = sim.Vehicle.create(1000, "flusher", 2);
  leader.speed = leader.cruiseSpeed = 5;
  car.speed = car.cruiseSpeed = 30;
  sim.simulation.vehicles = [leader, car];
  sim.simulation.step(1 / 60);
  assert.ok(car.accel < 0);
});

test("new vehicles wait for a safe gap before moving toward their preferred lane", () => {
  const sim = simulation();
  const car = sim.Vehicle.create(1000, "lateExiter", 0);
  const blocker = sim.Vehicle.create(1000, "normal", 1);
  car.speed = blocker.speed = 0;
  sim.simulation.vehicles = [car, blocker];
  sim.simulation.step(1 / 60);
  assert.equal(car.targetLane, 0);
  assert.equal(car.lane, 0);
});

test("courteous followers slow to make room, while zero courtesy does not", () => {
  function run(courtesy) {
    const sim = simulation();
    const road = sim.simulation;
    const merging = sim.Vehicle.create(1000, "normal", 0);
    const follower = sim.Vehicle.create(984, "normal", 1);
    merging.preferredLane = 1;
    merging.speed = merging.cruiseSpeed = sim.kmh(80);
    follower.speed = follower.cruiseSpeed = sim.kmh(100);
    follower.courtesy = courtesy;
    road.vehicles = [merging, follower];
    road.step(1 / 60);
    assert.equal(merging.targetLane, 0, "the initial unsafe gap must not be used");
    const initialSpeed = follower.speed;
    for (let i = 0; i < 480; i++) road.step(1 / 60);
    assert.equal(road.crashCount, 0);
    return { merging, follower, initialSpeed };
  }
  const courteous = run(100);
  const unwilling = run(0);
  assert.ok(courteous.initialSpeed < 100 / 3.6);
  assert.equal(unwilling.initialSpeed, 100 / 3.6);
  assert.ok(courteous.merging.lane > 0.99, "a yielding follower should let the driver merge");
  assert.ok(courteous.merging.position > courteous.follower.position);
});

test("courtesy is sampled once per continuing request and can be reconsidered later", () => {
  const sim = simulation();
  const road = sim.simulation;
  const merging = sim.Vehicle.create(1000, "normal", 0);
  const follower = sim.Vehicle.create(990, "normal", 1);
  merging.speed = sim.kmh(80);
  follower.speed = sim.kmh(100);
  follower.courtesy = 50;
  road.vehicles = [merging, follower];
  vm.runInContext("Math.random = () => 0.75", sim);
  assert.equal(road.requestCourtesy(0, 1, false), true);
  assert.equal(follower.courtesyRequest.accepted, false);
  vm.runInContext("Math.random = () => 0.1", sim);
  road.time = 0.5;
  road.requestCourtesy(0, 1, false);
  assert.equal(follower.courtesyRequest.accepted, false);
  road.time = 1.6;
  road.requestCourtesy(0, 1, false);
  assert.equal(follower.courtesyRequest.accepted, true);
});

test("courteous drivers make room for an on-ramp merge before it reaches the lane", () => {
  const sim = simulation();
  const merging = sim.Vehicle.create(1000, "normal", 0, true, true);
  const follower = sim.Vehicle.create(984, "normal", 0);
  merging.speed = sim.kmh(80);
  follower.speed = follower.cruiseSpeed = sim.kmh(100);
  follower.courtesy = 100;
  sim.simulation.vehicles = [merging, follower];
  sim.simulation.step(1 / 60);
  assert.ok(merging.mergeProgress < 0.7);
  assert.ok(follower.speed < sim.kmh(100));
});

test("zero courtesy still brakes to avoid a vehicle already ahead", () => {
  const sim = simulation();
  const leader = sim.Vehicle.create(1035, "normal", 1);
  const follower = sim.Vehicle.create(1000, "normal", 1);
  leader.speed = leader.cruiseSpeed = sim.kmh(60);
  follower.speed = follower.cruiseSpeed = sim.kmh(100);
  follower.courtesy = 0;
  sim.simulation.vehicles = [leader, follower];
  sim.simulation.step(1 / 60);
  assert.ok(follower.speed < sim.kmh(100));
});

test("an unavoidable high-speed collision can still cause a crash", () => {
  const sim = simulation();
  const leader = sim.Vehicle.create(1006.8, "normal", 2);
  const car = sim.Vehicle.create(1000, "normal", 2);
  leader.speed = leader.cruiseSpeed = 0;
  car.speed = car.cruiseSpeed = 35;
  sim.simulation.vehicles = [leader, car];
  sim.simulation.step(1 / 60);
  assert.equal(sim.simulation.crashCount, 1);
  assert.ok(car.crashed && leader.crashed);
});

test("look-ahead distance controls early avoidance of closures and stopped traffic", () => {
  for (const kind of ["closure", "stopped"]) {
    const sim = simulation();
    const road = sim.simulation;
    const car = sim.Vehicle.create(1000, "normal", 2);
    car.speed = car.cruiseSpeed = 30;
    if (kind === "closure") {
      road.addHazard("closure", 1200, 1300, 2);
      road.vehicles = [car];
    } else {
      const stopped = sim.Vehicle.create(1206, "normal", 2);
      stopped.speed = stopped.cruiseSpeed = 0;
      road.vehicles = [stopped, car];
    }
    const index = road.vehicles.indexOf(car);
    const leader = road.findLeader(index);
    const gap = leader.position - leader.footprint - car.position;
    sim.ui.lookAhead.value = 150;
    road.chooseLane(index, leader, gap, 36, []);
    assert.equal(car.targetLane, 2, kind);
    sim.ui.lookAhead.value = 250;
    road.chooseLane(index, leader, gap, 36, []);
    assert.equal(car.targetLane, 1, kind);
    for (let i = 0; i < 900 && car.position < 1320; i++) {
      road.step(1 / 60);
      if (car.position > 1100 && car.position < 1200) {
        assert.ok(car.lane < 1.3, `${kind}: vehicle returned too early`);
      }
    }
    assert.ok(car.position > 1200, `${kind}: vehicle failed to pass`);
    assert.equal(car.crashed, false);
  }
});

test("early avoidance waits for a safe adjacent gap, including beside a stopped leader", () => {
  const sim = simulation();
  const road = sim.simulation;
  const stopped = sim.Vehicle.create(1040, "normal", 2);
  stopped.speed = stopped.cruiseSpeed = 0;
  const car = sim.Vehicle.create(1000, "normal", 2);
  car.speed = car.cruiseSpeed = 30;
  const adjacent = sim.Vehicle.create(1000, "normal", 1);
  adjacent.speed = 30;
  road.vehicles = [stopped, car, adjacent];
  road.chooseLane(1, stopped, 1040 - stopped.footprint - 1000, 36, []);
  assert.equal(car.targetLane, 2);
  road.vehicles = [stopped, car];
  road.chooseLane(1, stopped, 1040 - stopped.footprint - 1000, 36, []);
  assert.equal(car.targetLane, 1);
});

test("avoidance is released when stopped traffic starts moving or a closure is removed", () => {
  const sim = simulation();
  const road = sim.simulation;
  const car = sim.Vehicle.create(1000, "normal", 2);
  const stopped = sim.Vehicle.create(1100, "normal", 2);
  stopped.speed = 0;
  road.vehicles = [stopped, car];
  road.chooseLane(1, stopped, 90, 30, []);
  assert.ok(car.avoidance);
  stopped.speed = sim.kmh(20);
  road.chooseLane(1, stopped, 90, 30, []);
  assert.equal(car.avoidance, null);
  road.vehicles = [car];
  road.addHazard("closure", 1100, 1200, 2);
  road.chooseLane(0, road.hazards[0], 100, 30, []);
  assert.ok(car.avoidance);
  road.hazards = [];
  road.chooseLane(0, null, Infinity, 30, []);
  assert.equal(car.avoidance, null);
});

test("vehicles avoid a closed lane and do not reenter it before its end", () => {
  const sim = simulation();
  assert.equal(sim.simulation.addHazard("closure", 1100, 1300, 2), true);
  const car = sim.Vehicle.create(1000, "flusher", 2);
  car.speed = car.cruiseSpeed = sim.kmh(100);
  sim.simulation.vehicles = [car];
  for (let i = 0; i < 1800 && car.position < 1320; i++) {
    sim.simulation.step(1 / 60);
    if (car.position > 1100 && car.position - car.footprint < 1300) {
      assert.ok(Math.abs(car.lane - 2) >= 0.78, "vehicle entered the closure");
    }
  }
  assert.ok(car.position > 1300, "vehicle should pass the closure");
  assert.equal(car.crashed, false);
});

test("an obstruction stops traffic when adjacent lanes are blocked", () => {
  const sim = simulation();
  for (const lane of [0, 1, 2]) assert.equal(sim.simulation.addHazard("obstruction", 1100, 1105, lane), true);
  const car = sim.Vehicle.create(1000, "normal", 1);
  car.speed = car.cruiseSpeed = sim.kmh(60);
  sim.simulation.vehicles = [car];
  for (let i = 0; i < 1800; i++) sim.simulation.step(1 / 60);
  assert.ok(car.position < 1100);
  assert.ok(car.speed < sim.kmh(1));
  assert.equal(car.crashed, false);
  assert.equal(sim.simulation.hazards.length, 3);
  sim.simulation.hazards = [];
  for (let i = 0; i < 600; i++) sim.simulation.step(1 / 60);
  assert.ok(car.position > 1105, "vehicle should resume after hazards are cleared");
});

test("closures clear overlapping vehicles while obstructions reject them and hazards persist through refill", () => {
  const sim = simulation();
  const car = sim.Vehicle.create(1000, "normal", 1);
  const adjacent = sim.Vehicle.create(1000, "normal", 2);
  const straddler = sim.Vehicle.create(1080, "straddler", 1.5);
  const outside = sim.Vehicle.create(1200, "normal", 1);
  sim.simulation.vehicles = [car, adjacent, straddler, outside];
  assert.equal(sim.simulation.addHazard("obstruction", 990, 1100, 1), false);
  assert.equal(sim.simulation.addHazard("closure", 1100, 990, 1), true);
  assert.equal(sim.simulation.vehicles.includes(car), false);
  assert.equal(sim.simulation.vehicles.includes(straddler), false);
  assert.equal(sim.simulation.vehicles.includes(adjacent), true);
  assert.equal(sim.simulation.vehicles.includes(outside), true);
  assert.equal(sim.simulation.addHazard("closure", 1200, 1400, 1), true);
  assert.equal(sim.simulation.hasClearanceAt(1300, 1, 10), false);
  sim.simulation.prefillHighway(0);
  assert.equal(sim.simulation.hazards.length, 2);
  sim.simulation.clearRoad();
  assert.equal(sim.simulation.hazards.length, 0);
});

test("an unavoidable collision with an obstruction crashes the vehicle without removing the hazard", () => {
  const sim = simulation();
  sim.simulation.addHazard("obstruction", 1006, 1011, 1);
  const car = sim.Vehicle.create(1005.5, "normal", 1);
  car.speed = car.cruiseSpeed = 35;
  sim.simulation.vehicles = [car];
  sim.simulation.step(1 / 60);
  assert.equal(car.crashed, true);
  assert.equal(sim.simulation.crashCount, 1);
  assert.equal(sim.simulation.hazards.length, 1);
  assert.ok(car.position < 1006);
});

test("a vehicle already moving away from a closed lane can finish the nearest safe merge", () => {
  const sim = simulation();
  sim.simulation.addHazard("closure", 1050, 1150, 0);
  const car = sim.Vehicle.create(1000, "flusher", 0.6);
  car.speed = car.cruiseSpeed = sim.kmh(100);
  sim.simulation.vehicles = [car];
  sim.simulation.step(1 / 60);
  assert.equal(car.targetLane, 1);
  assert.equal(sim.simulation.hasSweepSpace(0, 0, true), false);
});
