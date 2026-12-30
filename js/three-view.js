const WORLD_LANE_WIDTH = 3.6;
const WORLD_RAMP_EDGE = 13;

function vehicleWorldPose(car, origin) {
  let x = (1 - car.lane) * WORLD_LANE_WIDTH;
  let heading = 0;
  if (car.exiting || car.merging) {
    const length = car.exiting ? RAMP_LENGTH : RAMP_LENGTH * 0.65;
    const start = car.exiting ? car.exitStartS : car.mergeStartS;
    const progress = Math.max(0, Math.min(1, (car.position - start) / length));
    const from = car.exiting ? WORLD_LANE_WIDTH : WORLD_RAMP_EDGE;
    const to = car.exiting ? WORLD_RAMP_EDGE : WORLD_LANE_WIDTH;
    x = from + (to - from) * progress;
    heading = -Math.atan2(to - from, length);
  }
  return { x, z: origin - car.position, heading };
}

class ThreeFollowView {
  constructor(loadThree = async () => {
    const [THREE, { OrbitControls }] = await Promise.all([
      import("../vendor/three/three.module.js"), import("../vendor/three/OrbitControls.js")
    ]);
    return { THREE, OrbitControls };
  }) {
    this.loadThree = loadThree;
    this.button = document.getElementById("follow3dBtn");
    this.panel = document.getElementById("follow3dPanel");
    this.canvas = document.getElementById("follow3dCanvas");
    this.speedLabels = document.getElementById("speedLabels3d");
    this.labels = document.getElementById("speedLabels3dOverlay");
    this.active = false;
    this.renderer = null;
    this.cars = new Map();
    this.hazards = new Map();
    this.followedId = null;
    this.pointerDown = null;
    this.pointerMoved = false;
    this.button.addEventListener("click", () => this.toggle());
    this.speedLabels.addEventListener("change", () => { this.labels.hidden = !this.speedLabels.checked; });
    document.getElementById("reset3dBtn").addEventListener("click", () => this.resetCamera());
    this.canvas.addEventListener("dblclick", (event) => {
      event.preventDefault();
      this.resetCamera();
    });
    this.canvas.addEventListener("pointerdown", (event) => {
      this.pointerDown = { x: event.clientX, y: event.clientY, id: event.pointerId };
      this.pointerMoved = false;
    });
    this.canvas.addEventListener("pointermove", (event) => {
      if (this.pointerDown && event.pointerId === this.pointerDown.id &&
          Math.hypot(event.clientX - this.pointerDown.x, event.clientY - this.pointerDown.y) > 4) {
        this.pointerMoved = true;
      }
    });
    this.canvas.addEventListener("pointerup", () => { this.pointerDown = null; });
    this.canvas.addEventListener("pointercancel", () => {
      this.pointerDown = null;
      this.pointerMoved = true;
    });
    this.canvas.addEventListener("click", (event) => this.selectCar(event));
    this.canvas.addEventListener("webglcontextlost", (event) => {
      event.preventDefault();
      this.close("3D graphics context lost. Reload the page to restore 3D; the top-down simulation is still available.");
      this.button.disabled = true;
    });
  }

  close(message) {
    this.active = false;
    if (this.orbitControls) this.orbitControls.enabled = false;
    this.panel.hidden = true;
    resize();
    this.button.setAttribute("aria-pressed", "false");
    if (message) ui.placementStatus.textContent = message;
  }

  async toggle() {
    if (this.active) {
      this.close();
      return;
    }
    if (!getSelectedCar()) {
      ui.placementStatus.textContent = "Select a vehicle on the road first, then enable the 3D follow camera.";
      return;
    }
    this.button.disabled = true;
    try {
      if (!this.renderer) this.initialize(await this.loadThree());
    } catch (error) {
      console.error("Could not initialize the 3D follow camera.", error);
      this.close("3D camera unavailable: Three.js or WebGL2 could not initialize. The top-down simulation is still available.");
      return;
    } finally {
      this.button.disabled = false;
    }
    if (!getSelectedCar()) {
      this.close("The selected vehicle has left. Select another vehicle to use the 3D camera.");
      return;
    }
    this.active = true;
    this.orbitControls.enabled = true;
    this.panel.hidden = false;
    resize();
    this.followedId = null;
    followCamera = true;
    this.button.setAttribute("aria-pressed", "true");
    ui.placementStatus.textContent = "3D follow camera on. Click another vehicle in either view to follow it.";
    this.update(0);
    this.canvas.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  initialize({ THREE, OrbitControls }) {
    this.THREE = THREE;
    const renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color("#93b5cc");
    this.scene.fog = new THREE.Fog("#93b5cc", 180, 600);
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.1, 800);
    this.orbitControls = new OrbitControls(this.camera, this.canvas);
    this.orbitControls.enabled = false;
    this.orbitControls.enablePan = false;
    this.orbitControls.enableDamping = true;
    this.orbitControls.dampingFactor = 0.08;
    this.orbitControls.minPolarAngle = 0.12;
    this.orbitControls.maxPolarAngle = Math.PI / 2 - 0.04;
    this.orbitControls.maxDistance = 90;
    this.scene.add(new THREE.HemisphereLight("#ffffff", "#557044", 2.5));
    const sunlight = new THREE.DirectionalLight("#fff0d0", 2.2);
    sunlight.position.set(-30, 50, 20);
    this.scene.add(sunlight);
    this.box = new THREE.BoxGeometry(1, 1, 1);
    this.wheelGeometry = new THREE.CylinderGeometry(0.4, 0.4, 0.25, 10);
    this.roadMaterial = new THREE.MeshLambertMaterial({ color: "#343b43" });
    this.lineMaterial = new THREE.MeshBasicMaterial({ color: "#e7e9dc" });
    this.windowMaterial = new THREE.MeshLambertMaterial({ color: "#223345" });
    this.wheelMaterial = new THREE.MeshLambertMaterial({ color: "#14171c" });
    this.hazardMaterial = new THREE.MeshLambertMaterial({ color: "#ff9f1a" });
    this.road = new THREE.Group();
    const addBox = (width, height, length, x, y, material) => {
      const mesh = new THREE.Mesh(this.box, material);
      mesh.scale.set(width, height, length);
      mesh.position.set(x, y, -ROAD_LENGTH / 2);
      this.road.add(mesh);
    };
    addBox(300, 0.1, ROAD_LENGTH, 0, -0.15, new THREE.MeshLambertMaterial({ color: "#60784b" }));
    addBox(18, 0.1, ROAD_LENGTH, 0, -0.05, this.roadMaterial);
    for (const x of [-5.4, 5.4]) addBox(0.12, 0.02, ROAD_LENGTH, x, 0.02, this.lineMaterial);
    this.scene.add(this.road);
    this.dashes = new THREE.InstancedMesh(this.box, this.lineMaterial, 100);
    this.scene.add(this.dashes);
    this.ramps = new THREE.Group();
    this.scene.add(this.ramps);
    this.routesKey = null;
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.matrix = new THREE.Matrix4();
    this.cameraGoal = new THREE.Vector3();
    this.lookGoal = new THREE.Vector3();
    this.cameraShift = new THREE.Vector3();
    this.labelPosition = new THREE.Vector3();
    this.renderer = renderer;
  }

  createCar(car) {
    const THREE = this.THREE;
    const group = new THREE.Group();
    group.userData.vehicleId = car.id;
    const bodyMaterial = new THREE.MeshLambertMaterial();
    const brakeMaterial = new THREE.MeshBasicMaterial({ color: "#8b2020" });
    const body = new THREE.Mesh(this.box, bodyMaterial);
    const truck = car.archetype === "truck" || car.emergencyType === "fire";
    const length = car.footprint;
    const width = truck ? 2.5 : 1.9;
    body.scale.set(width, truck ? 2.3 : 0.85, length);
    body.position.y = truck ? 1.6 : 0.85;
    group.add(body);
    const cabin = new THREE.Mesh(this.box, this.windowMaterial);
    cabin.scale.set(width * 0.85, truck ? 0.9 : 0.65, length * (truck ? 0.2 : 0.48));
    cabin.position.set(0, truck ? 2.1 : 1.5, truck ? -length * 0.35 : 0);
    group.add(cabin);
    for (const x of [-width / 2, width / 2]) {
      for (const z of [-length * 0.3, length * 0.3]) {
        const wheel = new THREE.Mesh(this.wheelGeometry, this.wheelMaterial);
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(x, 0.4, z);
        group.add(wheel);
      }
      const brake = new THREE.Mesh(this.box, brakeMaterial);
      brake.scale.set(0.3, 0.2, 0.05);
      brake.position.set(x * 0.7, 0.85, length / 2 + 0.03);
      group.add(brake);
    }
    this.scene.add(group);
    const label = document.createElement("span");
    label.className = "speed-label";
    this.labels.appendChild(label);
    return { group, bodyMaterial, brakeMaterial, length, label, labelHeight: truck ? 3.5 : 2.5,
      archetype: car.archetype, emergencyType: car.emergencyType };
  }

  removeCar(id, model) {
    this.scene.remove(model.group);
    model.bodyMaterial.dispose();
    model.brakeMaterial.dispose();
    model.label.remove();
    this.cars.delete(id);
  }

  updateRamps(origin) {
    const routes = [
      ...EXITS.map((route) => ({ position: route.position, exiting: true })),
      ...ON_RAMPS.map((route) => ({ position: route.position, exiting: false }))
    ];
    for (const car of simulation.vehicles) {
      if (!car.exiting && !car.merging) continue;
      const position = car.exiting ? car.targetExitS : car.mergeStartS + RAMP_LENGTH * 0.65;
      if (!routes.some((route) => route.position === position && route.exiting === car.exiting)) {
        routes.push({ position, exiting: car.exiting });
      }
    }
    const key = routes.map((route) => `${route.position}:${route.exiting}`).join(",");
    if (key !== this.routesKey) {
      this.ramps.clear();
      for (const route of routes) {
        const start = route.exiting ? route.position - 25 : route.position - RAMP_LENGTH * 0.65;
        const length = route.exiting ? RAMP_LENGTH : RAMP_LENGTH * 0.65;
        const dx = (WORLD_RAMP_EDGE - WORLD_LANE_WIDTH) * (route.exiting ? 1 : -1);
        const ramp = new this.THREE.Mesh(this.box, this.roadMaterial);
        ramp.scale.set(WORLD_LANE_WIDTH, 0.1, Math.hypot(length, dx));
        ramp.position.set((WORLD_LANE_WIDTH + WORLD_RAMP_EDGE) / 2, 0, -start - length / 2);
        ramp.rotation.y = -Math.atan2(dx, length);
        this.ramps.add(ramp);
      }
      this.routesKey = key;
    }
    this.ramps.position.z = origin;
  }

  update(dt) {
    if (!this.active) return;
    const target = getSelectedCar();
    if (!target) {
      this.close("The followed vehicle has left. Select another vehicle to use the 3D camera.");
      return;
    }
    const origin = target.position;
    const liveIds = new Set();
    for (const car of simulation.vehicles) {
      if (Math.abs(car.position - origin) > 600) continue;
      liveIds.add(car.id);
      let model = this.cars.get(car.id);
      if (model && (model.length !== car.footprint || model.archetype !== car.archetype ||
          model.emergencyType !== car.emergencyType)) {
        this.removeCar(car.id, model);
        model = null;
      }
      if (!model) {
        model = this.createCar(car);
        this.cars.set(car.id, model);
      }
      const pose = vehicleWorldPose(car, origin);
      model.group.position.set(pose.x + Math.sin(pose.heading) * model.length / 2,
        0, pose.z + Math.cos(pose.heading) * model.length / 2);
      model.group.rotation.y = pose.heading + (car.crashed ? car.crashTilt : 0);
      model.bodyMaterial.color.set(car.crashed ? "#ff7a00" : heatmapMode ? speedColor(car) : COLORS[car.archetype]);
      model.bodyMaterial.emissive.set(car.id === target.id ? "#20405a" : "#000000");
      model.brakeMaterial.color.set(car.accel < -2 || car.brakeTapTimer > 0 ? "#ff2525" : "#8b2020");
      model.speed = car.speed;
    }
    for (const [id, model] of this.cars) if (!liveIds.has(id)) this.removeCar(id, model);
    const hazardIds = new Set();
    for (const hazard of simulation.hazards) {
      hazardIds.add(hazard.id);
      let mesh = this.hazards.get(hazard.id);
      if (!mesh) {
        mesh = new this.THREE.Mesh(this.box, this.hazardMaterial);
        this.hazards.set(hazard.id, mesh);
        this.scene.add(mesh);
      }
      const height = hazard.type === "closure" ? 0.3 : 0.8;
      mesh.scale.set(3.4, height, hazard.end - hazard.start);
      mesh.position.set((1 - hazard.lane) * WORLD_LANE_WIDTH, height / 2, origin - (hazard.start + hazard.end) / 2);
    }
    for (const [id, mesh] of this.hazards) {
      if (!hazardIds.has(id)) {
        this.scene.remove(mesh);
        this.hazards.delete(id);
      }
    }
    this.road.position.z = origin;
    this.updateRamps(origin);
    const dashStart = Math.floor((origin - 100) / 12) * 12;
    for (let i = 0; i < 100; i++) {
      const position = dashStart + Math.floor(i / 2) * 12;
      this.matrix.makeScale(0.12, 0.02, position >= 0 && position <= ROAD_LENGTH ? 3 : 0);
      this.matrix.setPosition(i % 2 ? 1.8 : -1.8, 0.02, origin - position);
      this.dashes.setMatrixAt(i, this.matrix);
    }
    this.dashes.instanceMatrix.needsUpdate = true;
    this.dashes.computeBoundingSphere();
    this.updateFollowCamera(target, dt);
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    if (this.width !== rect.width || this.height !== rect.height) {
      this.width = rect.width;
      this.height = rect.height;
      this.renderer.setSize(rect.width, rect.height, false);
      this.camera.aspect = rect.width / rect.height;
      this.camera.updateProjectionMatrix();
    }
    this.renderer.render(this.scene, this.camera);
    this.updateSpeedLabels();
  }

  resetCamera() {
    if (!this.active || !getSelectedCar()) return;
    this.followedId = null;
    this.update(0);
    ui.placementStatus.textContent = "3D camera reset behind the followed car.";
  }

  updateSpeedLabels() {
    this.labels.hidden = !this.speedLabels.checked;
    if (!this.speedLabels.checked) return;
    const selected = this.cars.get(getSelectedCar()?.id);
    const models = [...this.cars.values()].sort((a, b) => Number(b === selected) - Number(a === selected));
    const occupied = [];
    for (const model of models) {
      model.group.getWorldPosition(this.labelPosition);
      this.labelPosition.y += model.labelHeight;
      const nearby = this.camera.position.distanceToSquared(this.labelPosition) <= 150 * 150;
      this.labelPosition.project(this.camera);
      const { x, y, z } = this.labelPosition;
      model.label.hidden = !nearby || z < -1 || z > 1 || Math.abs(x) > 1 || Math.abs(y) > 1;
      if (model.label.hidden) continue;
      model.label.textContent = `${Math.round(model.speed * 3.6)} km/h`;
      model.label.style.left = `${(x + 1) * this.width / 2}px`;
      model.label.style.top = `${(1 - y) * this.height / 2}px`;
      const bounds = model.label.getBoundingClientRect();
      if (occupied.some((other) => bounds.left < other.right + 2 && bounds.right > other.left - 2 &&
          bounds.top < other.bottom + 2 && bounds.bottom > other.top - 2)) {
        model.label.hidden = true;
      } else {
        occupied.push(bounds);
      }
    }
  }

  updateFollowCamera(target, dt) {
    const pose = vehicleWorldPose(target, target.position);
    this.lookGoal.set(pose.x + Math.sin(pose.heading) * target.footprint / 2,
      1.3, Math.cos(pose.heading) * target.footprint / 2);
    this.orbitControls.minDistance = Math.max(6, target.footprint * 0.7 + 3);
    if (this.followedId !== target.id) {
      const distance = Math.max(16, target.footprint + 9);
      this.cameraGoal.set(this.lookGoal.x + Math.sin(pose.heading) * distance,
        7, this.lookGoal.z + Math.cos(pose.heading) * distance);
      this.camera.position.copy(this.cameraGoal);
      this.orbitControls.target.copy(this.lookGoal);
      this.orbitControls.saveState();
      this.orbitControls.reset();
    } else {
      this.cameraShift.copy(this.lookGoal).sub(this.orbitControls.target);
      this.camera.position.add(this.cameraShift);
    }
    this.orbitControls.target.copy(this.lookGoal);
    this.orbitControls.update(dt);
    this.followedId = target.id;
  }

  selectCar(event) {
    if (!this.active || this.pointerMoved || event.detail > 1) return;
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.set((event.clientX - rect.left) / rect.width * 2 - 1,
      -(event.clientY - rect.top) / rect.height * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects([...this.cars.values()].map((model) => model.group), true);
    if (!hits.length) return;
    let object = hits[0].object;
    while (object && object.userData.vehicleId === undefined) object = object.parent;
    if (object && simulation.vehicles.some((car) => car.id === object.userData.vehicleId)) {
      selectedId = object.userData.vehicleId;
      followCamera = true;
      syncInspector();
    }
  }
}

const threeFollowView = new ThreeFollowView();
