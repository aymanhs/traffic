class TripStatistics {
  constructor(initialSpeed) {
    this.time = 0;
    this.distance = 0;
    this.stoppedTime = 0;
    this.maxSpeed = initialSpeed;
  }

  get averageSpeed() {
    return this.time > 0 ? this.distance / this.time : null;
  }

  recordSpeed(speed) {
    this.maxSpeed = Math.max(this.maxSpeed, speed);
  }

  recordStep(dt, distance, speed) {
    this.time += dt;
    this.distance += Math.max(0, distance);
    if (speed < kmh(1)) this.stoppedTime += dt;
  }
}

class Vehicle {
  static nextId = 1;

  constructor({ position, lane, archetype, length, speed, cruiseSpeed, preferredLane, headway, courtesy = 50, merging = false, targetExitS = null, seed }) {
    this.id = Vehicle.nextId++;
    this.position = position;
    this.lane = lane;
    this.targetLane = lane;
    this.speed = speed;
    this.accel = 0;
    this.length = length;
    this.archetype = archetype;
    this.cruiseSpeed = cruiseSpeed;
    this.preferredLane = preferredLane;
    this.headway = headway;
    this.courtesy = courtesy;
    this.courtesyRequest = null;
    this.brakeTapTimer = 0;
    this.flashing = false;
    this.filterLeaderId = null;
    this.passing = null;
    this.avoidance = null;
    this.yieldTimer = 0;
    this.yieldLane = null;
    this.wakeTimer = 0;
    this.crashed = false;
    this.crashTilt = 0;
    this.exiting = false;
    this.exitStartS = 0;
    this.exitProgress = 0;
    this.merging = merging;
    this.mergeStartS = position;
    this.mergeProgress = merging ? 0 : 1;
    this.targetExitS = targetExitS;
    this.delaySec = 0;
    this.trip = new TripStatistics(speed);
    this.seed = seed;
  }

  static create(position, archetype, lane, merging = false, ideal = false) {
    const length = archetype === "truck" ? 12 + Math.random() * (MAX_TRUCK_LENGTH - 12) : (archetype === "straddler" ? 5.0 : 4.5);
    let cruiseKmh = 112 + Math.random() * 16;
    let preferredLane = lane;
    let headway = 1.1;

    if (archetype === "normal") {
      if (merging) preferredLane = Math.floor(Math.random() * 3);
      cruiseKmh = 80 + 20 * preferredLane + (Math.random() - 0.5) * 4;
    } else if (archetype === "truck") {
      cruiseKmh = Math.random() < 0.9 ? 75 + Math.random() * 20 : 100 + Math.random() * 10;
      preferredLane = 0;
      headway = 1.6;
    } else if (archetype === "middleCamper") {
      cruiseKmh = 78 + Math.random() * 6;
      preferredLane = 1;
      headway = 1.45;
    } else if (archetype === "flusher") {
      cruiseKmh = 132 + Math.random() * 12;
      preferredLane = 2;
      headway = 0.55;
    } else if (archetype === "distracted") {
      cruiseKmh = 95 + Math.random() * 18;
      headway = 1.35;
    } else if (archetype === "lateExiter") {
      cruiseKmh = 118 + Math.random() * 12;
      preferredLane = 2;
    } else if (archetype === "straddler") {
      cruiseKmh = 90 + Math.random() * 10;
      preferredLane = 1.5;
    }

    if (ideal && archetype === "truck") {
      cruiseKmh = 78 + Math.random() * 4;
    } else if (ideal) {
      headway = 1.15 + Math.random() * 0.1;
    }

    const upcomingExits = EXITS.filter((exit) => exit.position > position + 220);
    const targetExitS =
      archetype === "lateExiter" && upcomingExits.length > 0
        ? upcomingExits[Math.floor(Math.random() * upcomingExits.length)].position
        : null;
    const speed = merging ? kmh(ideal ? 72 : 68) : kmh(cruiseKmh) * (ideal ? 1 : 0.94);
    return new Vehicle({
      position, lane, archetype, length, speed, cruiseSpeed: kmh(cruiseKmh),
      preferredLane, headway, courtesy: ideal ? 100 : 50, merging, targetExitS, seed: Math.random() * Math.PI * 2
    });
  }

  static createEmergency(position, lane, type) {
    const vehicle = Vehicle.create(position, "emergency", lane);
    vehicle.emergencyType = type;
    vehicle.length = type === "fire" ? 9 : type === "ambulance" ? 6 : 4.5;
    vehicle.cruiseSpeed = kmh(type === "fire" ? 110 : 130);
    vehicle.speed = 0;
    vehicle.trip.maxSpeed = 0;
    vehicle.headway = 0.8;
    return vehicle;
  }

  static createWreck(position, lane) {
    const tilt = (Math.random() - 0.5) * 0.34;
    const vehicle = new Vehicle({
      position, lane, archetype: "normal", length: 4.5, speed: 0,
      cruiseSpeed: kmh(115), preferredLane: lane, headway: 1.1,
      seed: Math.random() * Math.PI * 2
    });
    vehicle.crashed = true;
    vehicle.crashTilt = tilt;
    vehicle.mergeStartS = 0;
    return vehicle;
  }

  get footprint() {
    return this.length * CAR_DRAW_SCALE;
  }

  setSpeed(speed) {
    this.speed = speed;
    this.trip.recordSpeed(speed);
  }

  setArchetype(archetype) {
    const wasTruck = this.archetype === "truck";
    const wasEmergency = this.archetype === "emergency";
    this.archetype = archetype;
    this.filterLeaderId = null;
    this.passing = null;
    if (wasEmergency) delete this.emergencyType;
    if (archetype === "truck" && !wasTruck) {
      this.length = 15;
      this.cruiseSpeed = kmh(84);
      this.headway = 1.6;
      this.preferredLane = 0;
      this.targetLane = this.lane;
    } else if ((wasTruck || wasEmergency) && archetype !== "truck") {
      this.length = archetype === "straddler" ? 5 : 4.5;
    }
    if (archetype === "lateExiter" && this.targetExitS === null) {
      const upcoming = EXITS.find((exit) => exit.position > this.position + 180);
      this.targetExitS = upcoming ? upcoming.position : EXITS[EXITS.length - 1].position;
    } else if (archetype !== "lateExiter") {
      this.targetExitS = null;
    }
    if (archetype === "straddler") {
      this.preferredLane = 1.5;
      this.targetLane = 1.5;
    }
  }

  toggleWreck() {
    this.crashed = !this.crashed;
    if (this.crashed) {
      this.speed = 0;
      this.accel = 0;
      this.exiting = false;
      this.merging = false;
      this.crashTilt = (Math.random() - 0.5) * 0.3;
    } else {
      this.crashTilt = 0;
    }
    return this.crashed;
  }

  crashInCollision() {
    this.crashed = true;
    this.speed = 0;
    this.accel = 0;
    this.flashing = false;
    if (this.crashTilt === 0) this.crashTilt = (Math.random() - 0.5) * 0.28;
  }

  advanceSpecialState(dt) {
    if (this.crashed) {
      this.speed = 0;
      this.delaySec += dt;
      return true;
    }
    if (this.exiting) {
      this.speed = Math.max(kmh(42), this.speed - 4.0 * dt);
      this.position += this.speed * dt;
      this.exitProgress = Math.min(1.2, (this.position - this.exitStartS) / RAMP_LENGTH);
      return true;
    }
    if (this.merging) {
      this.speed = Math.min(this.cruiseSpeed * 0.9, this.speed + 2.4 * dt);
      this.position += this.speed * dt;
      this.mergeProgress = Math.min(1, (this.position - this.mergeStartS) / (RAMP_LENGTH * 0.65));
      if (this.mergeProgress >= 1) {
        this.merging = false;
        this.lane = 0;
      }
      return true;
    }
    return false;
  }

  advancePosition(dt) {
    this.trip.recordSpeed(this.speed);
    if (this.crashed || this.exiting || this.merging) return;
    this.position += this.speed * dt;
    const latSpeed = this.archetype === "lateExiter" || this.archetype === "flusher" || this.archetype === "emergency"
      ? 1.5
      : (this.yieldTimer > 0 ? 1.25 : (this.archetype === "straddler" && this.wakeTimer === 0 ? 0.08 : 0.9));
    const diff = this.targetLane - this.lane;
    const maxStep = latSpeed * dt;
    if (Math.abs(diff) <= maxStep) {
      this.lane = this.targetLane;
    } else {
      this.lane += Math.sign(diff) * maxStep;
    }
  }
}
