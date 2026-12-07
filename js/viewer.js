// Camera presets, loading bar and lab containment for the oedometer lab viewer.
// glTF coordinates (metres): +X towards the free bench end, +Y up, the room's front wall is at -Z.

// ---- the lab interior: the camera can never leave this box (walls, floor, ceiling)
const ROOM = { x: [-2.80, 1.90], y: [-0.76, 2.25], z: [-2.60, 0.75] };
const WALL_GAP = 0.15;    // camera always stays at least 15 cm from any wall / floor / ceiling
const TARGET_GAP = 0.30;  // the orbit / pan centre stays at least 30 cm inside the room

// the five cameras of the Cinema 4D project (CAM_00 ... CAM_04), converted 1:1 to glTF orbit values
const VIEWS = {
  primary:   { target: "-0.120m 0.260m 0.050m",  orbit: "138.00deg 75.00deg 1.650m", fov: "42.0deg" },  // establishing shot on Station 01 (closer than CAM_00, free to orbit ~210 deg)
  frontleft: { target: "0.000m 0.230m 0.200m",   orbit: "-172.87deg 87.16deg 2.422m", fov: "48.5deg" }, // CAM_01_Hero_34_FrontLeft
  celltop:   { target: "0.000m 0.335m 0.089m",   orbit: "166.37deg 49.35deg 0.391m", fov: "21.0deg" },  // CAM_02_Macro_Cell_TopDown
  frontelev: { target: "0.000m 0.020m 0.000m",   orbit: "180.00deg 88.68deg 2.601m", fov: "25.4deg" },  // CAM_03_Front_Elevation
  side:      { target: "0.000m 0.200m -0.090m",  orbit: "90.93deg 88.45deg 1.851m",  fov: "35.1deg" },  // CAM_04_Side_Profile
};

const mv = document.getElementById("lab");
const buttons = document.querySelectorAll(".views button");

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

// largest distance from point p along unit direction d that stays inside the room (minus the wall gap)
function maxReach(p, d) {
  let t = Infinity;
  for (const [axis, comp] of [["x", d.x], ["y", d.y], ["z", d.z]]) {
    const [lo, hi] = ROOM[axis];
    if (comp > 1e-6) t = Math.min(t, (hi - WALL_GAP - p[axis]) / comp);
    else if (comp < -1e-6) t = Math.min(t, (lo + WALL_GAP - p[axis]) / comp);
  }
  return Math.max(t, 0.05);
}

// target (x,y,z) + orbit (theta, phi radians, radius) -> the same values pulled inside the lab
function insideLab(tx, ty, tz, theta, phi, radius) {
  const x = clamp(tx, ROOM.x[0] + TARGET_GAP, ROOM.x[1] - TARGET_GAP);   // orbit / pan centre stays in
  const y = clamp(ty, ROOM.y[0] + TARGET_GAP, ROOM.y[1] - TARGET_GAP);
  const z = clamp(tz, ROOM.z[0] + TARGET_GAP, ROOM.z[1] - TARGET_GAP);
  const d = { x: Math.sin(phi) * Math.sin(theta), y: Math.cos(phi), z: Math.sin(phi) * Math.cos(theta) };
  const r = Math.min(radius, maxReach({ x, y, z }, d));                  // camera stays in, same line of sight
  return { x, y, z, theta, phi, r, changed: x !== tx || y !== ty || z !== tz || r !== radius };
}

// user dragging / zooming / panning: stop at the walls (preset moves are pre-clamped in go())
// wantR = the viewing distance the visitor chose (preset or their own zoom). A wall pulls the camera in at once;
// when the visitor lets go, the camera eases back out to wantR as far as the room allows.
let fixing = false, wantR = null, lastSet = null, restoreTimer = null;
function keepInsideLab(e) {
  if (fixing) return;
  if (e && e.type === "camera-change" && e.detail && e.detail.source !== "user-interaction") return;
  const t = mv.getCameraTarget(), o = mv.getCameraOrbit();
  if (wantR === null || lastSet === null || Math.abs(o.radius - lastSet) > 0.01) { wantR = o.radius; lastSet = null; }
  const c = insideLab(t.x, t.y, t.z, o.theta, o.phi, o.radius);
  if (c.changed) {
    fixing = true;
    mv.cameraTarget = `${c.x}m ${c.y}m ${c.z}m`;
    mv.cameraOrbit = `${c.theta}rad ${c.phi}rad ${c.r}m`;
    mv.jumpCameraToGoal();
    lastSet = c.r;
    requestAnimationFrame(() => { fixing = false; });
  }
  clearTimeout(restoreTimer);
  restoreTimer = setTimeout(restoreDistance, 250);
}
function restoreDistance() {
  if (wantR === null) return;
  const t = mv.getCameraTarget(), o = mv.getCameraOrbit();
  const c = insideLab(t.x, t.y, t.z, o.theta, o.phi, wantR);
  if (c.r > o.radius + 0.01) {
    lastSet = c.r;
    mv.cameraOrbit = `${o.theta}rad ${o.phi}rad ${c.r}m`;      // smooth ease back out
  }
}

mv.addEventListener("camera-change", keepInsideLab);
// ---- model: the fully Redshift-baked lab (multi-file glTF in models/)
const quality = document.getElementById("quality");
mv.addEventListener("error", () => {
  quality.textContent = "The 3D model could not be loaded - please refresh the page.";
  quality.hidden = false;
});
// depth precision: model-viewer puts the near clip plane at 1/1000 of the model size (1.2 cm here), which leaves
// too little depth resolution for faces a fraction of a millimetre apart -> flicker. The camera stays 15 cm off
// the walls and 30 cm from its target, so a 4 cm near plane is safe and roughly 3x more precise.
const NEAR = 0.04;
function tightenDepth() {
  const sym = Object.getOwnPropertySymbols(mv).find(s => s.description === "scene");
  const cam = sym && mv[sym] && mv[sym].camera;
  if (cam && cam.near !== NEAR) { cam.near = NEAR; cam.updateProjectionMatrix(); }
}
mv.addEventListener("camera-change", tightenDepth);
mv.addEventListener("load", () => { tightenDepth(); go("primary"); });
mv.src = "models/oedometer_lab.gltf?v=20261207w6";   // version tag: browsers never mix cached files from different releases

const num = s => parseFloat(s);
const rad = s => s.trim().endsWith("deg") ? num(s) * Math.PI / 180 : num(s);

function go(name) {
  const v = VIEWS[name];
  if (!v) return;
  const [tx, ty, tz] = v.target.split(/\s+/).map(num);
  const [th, ph, r] = v.orbit.split(/\s+/);
  const c = insideLab(tx, ty, tz, rad(th), rad(ph), num(r));
  wantR = num(r); lastSet = c.r;
  mv.cameraTarget = `${c.x}m ${c.y}m ${c.z}m`;
  mv.cameraOrbit = `${c.theta}rad ${c.phi}rad ${c.r}m`;
  mv.fieldOfView = v.fov;
  buttons.forEach(b => b.classList.toggle("active", b.dataset.view === name));
}

buttons.forEach(b => b.addEventListener("click", () => go(b.dataset.view)));

// loading progress
const bar = mv.querySelector(".progress");
const fill = mv.querySelector(".progress-fill");
mv.addEventListener("progress", e => {
  const p = e.detail.totalProgress;
  fill.style.width = (p * 100) + "%";
  if (p >= 1) bar.classList.add("hide");
});
