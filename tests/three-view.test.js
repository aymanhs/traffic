const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");

function view() {
  const elements = new Map();
  const document = {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, {
        hidden: true, disabled: false, attributes: {}, listeners: {},
        addEventListener(type, handler) { this.listeners[type] = handler; },
        setAttribute(name, value) { this.attributes[name] = value; },
        scrollIntoView() { this.scrolled = true; }
      });
      return elements.get(id);
    }
  };
  const car = { id: 1, position: 1000, lane: 0, footprint: 6.5 };
  const errors = [];
  const context = vm.createContext({
    document, RAMP_LENGTH: 85, selected: car,
    getSelectedCar() { return context.selected; },
    ui: { placementStatus: { textContent: "" } },
    console: { error(...args) { errors.push(args); } }, followCamera: false, resize() {}
  });
  vm.runInContext(readFileSync(join(__dirname, "../js/three-view.js"), "utf8"), context);
  return { context, car, errors, camera: vm.runInContext("threeFollowView", context), document };
}

test("world poses map highway lane direction and relative longitudinal positions", () => {
  const { context, car } = view();
  for (const [lane, x] of [[0, 3.6], [1, 0], [2, -3.6], [0.5, 1.8]]) {
    const pose = context.vehicleWorldPose({ ...car, lane }, 950);
    assert.equal(pose.x, x);
    assert.equal(pose.z, -50);
    assert.equal(pose.heading, 0);
  }
});

test("world ramp poses stay continuous at merges and departures", () => {
  const { context, car } = view();
  const exit = { ...car, exiting: true, exitStartS: 1775 };
  const entry = { ...car, merging: true, mergeStartS: 2250 - 85 * 0.65 };
  for (const progress of [0, 0.5, 1]) {
    const exitPose = context.vehicleWorldPose({ ...exit, position: 1775 + 85 * progress }, 1800);
    assert.equal(exitPose.x, 3.6 + 9.4 * progress);
    assert.ok(exitPose.heading < 0);
    const entryPose = context.vehicleWorldPose({
      ...entry, position: entry.mergeStartS + 85 * 0.65 * progress
    }, 2250);
    assert.ok(Math.abs(entryPose.x - (13 - 9.4 * progress)) < 1e-10);
    assert.ok(entryPose.heading > 0);
  }
});

test("enabling 3D without a selected vehicle gives guidance without loading graphics", async () => {
  const { context, camera } = view();
  context.selected = null;
  camera.loadThree = () => { throw new Error("must not load"); };
  await camera.toggle();
  assert.equal(camera.active, false);
  assert.match(context.ui.placementStatus.textContent, /Select a vehicle/);
});

test("a failed Three.js or WebGL initialization is reported and keeps 2D usable", async () => {
  const { context, camera, errors } = view();
  camera.loadThree = async () => { throw new Error("WebGL unavailable"); };
  await camera.toggle();
  assert.equal(camera.active, false);
  assert.equal(camera.panel.hidden, true);
  assert.equal(camera.button.disabled, false);
  assert.equal(camera.button.attributes["aria-pressed"], "false");
  assert.match(context.ui.placementStatus.textContent, /unavailable/);
  assert.equal(errors.length, 1);
});

test("the chase view can be toggled and closes when its vehicle leaves", async () => {
  const { context, camera } = view();
  let loads = 0;
  camera.loadThree = async () => { loads++; return {}; };
  camera.initialize = () => {
    camera.renderer = {};
    camera.orbitControls = { enabled: false };
  };
  const update = camera.update;
  camera.update = () => {};
  await camera.toggle();
  assert.equal(camera.active, true);
  assert.equal(camera.panel.hidden, false);
  assert.equal(context.followCamera, true);
  await camera.toggle();
  assert.equal(camera.active, false);
  await camera.toggle();
  assert.equal(loads, 1);
  camera.update = update;
  context.selected = null;
  camera.update(1 / 60);
  assert.equal(camera.active, false);
  assert.equal(camera.panel.hidden, true);
  assert.match(context.ui.placementStatus.textContent, /vehicle has left/);
});

test("orbit angle and distance remain unchanged while following a moving or lane-changing car", async () => {
  const { Vector3 } = await import("../vendor/three/three.core.js");
  const { camera, car } = view();
  camera.camera = { position: new Vector3() };
  camera.cameraGoal = new Vector3();
  camera.lookGoal = new Vector3();
  camera.cameraShift = new Vector3();
  let updates = 0;
  camera.orbitControls = { target: new Vector3(), update() { updates++; }, saveState() {}, reset() {} };
  camera.updateFollowCamera(car, 1 / 60);
  camera.camera.position.set(20, 10, -15);
  const offset = camera.camera.position.clone().sub(camera.orbitControls.target);
  car.position += 200;
  car.lane = 2;
  camera.updateFollowCamera(car, 1 / 60);
  const followedOffset = camera.camera.position.clone().sub(camera.orbitControls.target);
  assert.ok(followedOffset.distanceTo(offset) < 1e-10);
  assert.equal(camera.orbitControls.target.x, -3.6);
  assert.equal(updates, 2);
  const anotherCar = { ...car, id: 2 };
  camera.updateFollowCamera(anotherCar, 1 / 60);
  assert.equal(camera.followedId, 2);
  assert.ok(camera.camera.position.z > camera.orbitControls.target.z);
  camera.active = true;
  camera.update = (dt) => camera.updateFollowCamera(car, dt);
  camera.camera.position.set(20, 10, -15);
  camera.canvas.listeners.dblclick({ preventDefault() {} });
  assert.equal(camera.camera.position.x, -3.6);
  assert.equal(camera.camera.position.y, 7);
  assert.equal(camera.camera.position.z, car.footprint / 2 + 16);
  assert.equal(camera.followedId, car.id);
});

test("orbit drags do not select cars, while an ordinary click still performs hit testing", () => {
  const { camera } = view();
  camera.active = true;
  camera.canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 360 });
  camera.pointer = { set() {} };
  let picks = 0;
  camera.raycaster = { setFromCamera() {}, intersectObjects() { picks++; return []; } };
  camera.canvas.listeners.pointerdown({ clientX: 100, clientY: 100, pointerId: 1 });
  camera.canvas.listeners.pointermove({ clientX: 150, clientY: 100, pointerId: 1 });
  camera.canvas.listeners.pointerup();
  camera.selectCar({ clientX: 150, clientY: 100 });
  assert.equal(picks, 0);
  camera.canvas.listeners.pointerdown({ clientX: 100, clientY: 100, pointerId: 2 });
  camera.canvas.listeners.pointerup();
  camera.selectCar({ clientX: 100, clientY: 100 });
  assert.equal(picks, 1);
});

test("speed labels show rounded km/h, follow projection, and hide outside the visible nearby scene", async () => {
  const { Vector3, PerspectiveCamera } = await import("../vendor/three/three.core.js");
  const { camera } = view();
  camera.camera = new PerspectiveCamera(60, 800 / 360, 0.1, 800);
  camera.camera.position.set(0, 0, 10);
  camera.camera.lookAt(0, 0, 0);
  camera.camera.updateMatrixWorld();
  camera.labelPosition = new Vector3();
  camera.width = 800;
  camera.height = 360;
  camera.speedLabels.checked = true;
  const position = new Vector3(0, 0, 0);
  const label = { style: {}, hidden: true,
    getBoundingClientRect() { return { left: 370, right: 430, top: 100, bottom: 120 }; } };
  const model = { group: { getWorldPosition(vector) { return vector.copy(position); } },
    label, labelHeight: 2.5, speed: 10.1 };
  camera.cars.set(1, model);
  camera.updateSpeedLabels();
  assert.equal(label.textContent, "36 km/h");
  assert.equal(label.hidden, false);
  assert.equal(label.style.left, "400px");
  assert.ok(parseFloat(label.style.top) < 180);
  model.speed = 0;
  camera.updateSpeedLabels();
  assert.equal(label.textContent, "0 km/h");
  const otherLabel = { ...label, style: {} };
  camera.cars.set(2, { ...model, label: otherLabel });
  camera.updateSpeedLabels();
  assert.equal(label.hidden, false);
  assert.equal(otherLabel.hidden, true);
  camera.cars.delete(2);
  for (const outside of [[0, 0, 20], [100, 0, 0], [0, 0, -160]]) {
    position.set(...outside);
    camera.updateSpeedLabels();
    assert.equal(label.hidden, true);
  }
  camera.speedLabels.checked = false;
  camera.speedLabels.listeners.change();
  assert.equal(camera.labels.hidden, true);
  camera.speedLabels.checked = true;
  camera.speedLabels.listeners.change();
  assert.equal(camera.labels.hidden, false);
});

test("removing a vehicle also removes its speed label", () => {
  const { camera } = view();
  let removed = false;
  camera.scene = { remove() {} };
  const model = { group: {}, bodyMaterial: { dispose() {} }, brakeMaterial: { dispose() {} },
    label: { remove() { removed = true; } } };
  camera.cars.set(1, model);
  camera.removeCar(1, model);
  assert.equal(removed, true);
  assert.equal(camera.cars.size, 0);
});
