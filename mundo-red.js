import * as THREE from "./vendor/three/three.module.js";

const RADIUS = 2.05;
// Stylized continent outlines in longitude/latitude; no external map textures.
const continents = [
  [
    [-168, 70],
    [-130, 73],
    [-105, 58],
    [-58, 52],
    [-80, 24],
    [-98, 16],
    [-118, 30],
    [-135, 55],
  ],
  [
    [-81, 12],
    [-65, 9],
    [-35, -5],
    [-43, -24],
    [-69, -55],
    [-76, -30],
  ],
  [
    [-17, 36],
    [10, 38],
    [35, 30],
    [51, 12],
    [35, -5],
    [30, -34],
    [15, -35],
    [-4, 5],
  ],
  [
    [-10, 36],
    [-10, 59],
    [25, 72],
    [70, 73],
    [180, 66],
    [165, 46],
    [140, 35],
    [124, 8],
    [104, -5],
    [76, 8],
    [45, 30],
  ],
  [
    [113, -13],
    [136, -10],
    [154, -24],
    [146, -39],
    [116, -34],
  ],
  [
    [-55, 60],
    [-25, 64],
    [-20, 82],
    [-50, 82],
  ],
  [
    [46, -13],
    [51, -17],
    [49, -26],
    [44, -24],
  ],
];
function inside(x, y, polygon) {
  let hit = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [ax, ay] = polygon[i],
      [bx, by] = polygon[j];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax)
      hit = !hit;
  }
  return hit;
}
function point(longitude, latitude, radius = RADIUS) {
  const lon = (longitude * Math.PI) / 180,
    lat = (latitude * Math.PI) / 180;
  return new THREE.Vector3(
    radius * Math.cos(lat) * Math.sin(lon),
    radius * Math.sin(lat),
    radius * Math.cos(lat) * Math.cos(lon),
  );
}
function glowTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext("2d"),
    gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(0.16, "rgba(255,255,255,.95)");
  gradient.addColorStop(0.42, "rgba(255,255,255,.25)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}
export function createConnectedWorld(color) {
  const world = new THREE.Group(),
    texture = glowTexture();
  const globe = new THREE.Mesh(
    new THREE.SphereGeometry(RADIUS * 0.99, 48, 32),
    new THREE.MeshPhongMaterial({
      color: 0x071c30,
      emissive: 0x082033,
      shininess: 38,
      transparent: true,
      opacity: 0.9,
    }),
  );
  globe.userData.preserveColor = true;
  world.add(globe);
  const mesh = new THREE.IcosahedronGeometry(RADIUS, 3);
  world.add(
    new THREE.LineSegments(
      new THREE.WireframeGeometry(mesh),
      new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.095 }),
    ),
  );
  mesh.dispose();
  const dots = [];
  for (let latitude = -56; latitude <= 80; latitude += 4) {
    const step = 4 / Math.max(0.25, Math.cos((latitude * Math.PI) / 180));
    for (let longitude = -180; longitude < 180; longitude += step) {
      if (continents.some((polygon) => inside(longitude, latitude, polygon)))
        dots.push(...point(longitude, latitude, RADIUS + 0.018).toArray());
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(dots, 3));
  world.add(
    new THREE.Points(
      geometry,
      new THREE.PointsMaterial({
        color,
        size: 0.085,
        transparent: true,
        opacity: 1,
        map: texture,
        alphaTest: 0.02,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    ),
  );
  // Hubs span the globe, so turning the object reveals further routes.
  const locations = [
    [-74, 41],
    [-122, 38],
    [-100, 20],
    [-78, -1],
    [-46, -23],
    [-58, -35],
    [-0.1, 51],
    [2, 49],
    [13, 52],
    [31, 30],
    [18, -34],
    [37, -1],
    [55, 25],
    [77, 29],
    [104, 1],
    [121, 31],
    [140, 36],
    [151, -34],
  ];
  const hubMaterial = new THREE.SpriteMaterial({
    map: texture,
    color,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const hubs = locations.map(([lon, lat]) => point(lon, lat, RADIUS + 0.04));
  for (const position of hubs) {
    const dot = new THREE.Sprite(hubMaterial);
    dot.position.copy(position);
    dot.scale.setScalar(0.18);
    world.add(dot);
  }
  const pairs = [
    [0, 1],
    [0, 3],
    [0, 6],
    [1, 2],
    [1, 16],
    [2, 3],
    [3, 4],
    [4, 5],
    [4, 10],
    [6, 7],
    [6, 8],
    [7, 9],
    [8, 12],
    [9, 11],
    [10, 11],
    [11, 12],
    [12, 13],
    [13, 14],
    [14, 15],
    [15, 16],
    [14, 17],
    [16, 17],
    [6, 15],
  ];
  const routes = [];
  const routeMaterial = new THREE.LineBasicMaterial({
    color,
    transparent: true,
    opacity: 0.8,
    blending: THREE.AdditiveBlending,
  });
  const signalMaterial = new THREE.SpriteMaterial({
    map: texture,
    color: 0xd8fff6,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  pairs.forEach(([a, b], index) => {
    const start = hubs[a],
      end = hubs[b];
    const height = RADIUS + 0.16 + start.distanceTo(end) * 0.19;
    const middle = start.clone().add(end).normalize().multiplyScalar(height);
    const curve = new THREE.CatmullRomCurve3([
      start,
      start.clone().lerp(middle, 0.65).normalize().multiplyScalar(height),
      middle,
      end.clone().lerp(middle, 0.65).normalize().multiplyScalar(height),
      end,
    ]);
    world.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(curve.getPoints(48)),
        routeMaterial,
      ),
    );
    const signal = new THREE.Sprite(signalMaterial);
    signal.scale.setScalar(0.105);
    world.add(signal);
    routes.push({ curve, signal, offset: index / pairs.length });
  });
  // An atmospheric rim gives the globe a silhouette without a postprocessing pass.
  const atmosphere = new THREE.Mesh(
    new THREE.SphereGeometry(RADIUS * 1.045, 48, 32),
    new THREE.ShaderMaterial({
      uniforms: { tint: { value: new THREE.Color(color) } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.BackSide,
      vertexShader:
        "varying vec3 vNormal; varying vec3 vView; void main(){vec4 p=modelViewMatrix*vec4(position,1.0);vNormal=normalize(normalMatrix*normal);vView=normalize(-p.xyz);gl_Position=projectionMatrix*p;}",
      fragmentShader:
        "uniform vec3 tint;varying vec3 vNormal;varying vec3 vView;void main(){float edge=pow(1.0-abs(dot(normalize(vNormal),normalize(vView))),3.0);gl_FragColor=vec4(tint,edge*0.38);}",
    }),
  );
  world.add(atmosphere);
  for (let i = 0; i < 2; i++) {
    const orbit = new THREE.Mesh(
      new THREE.TorusGeometry(RADIUS + 0.45 + i * 0.18, 0.006, 5, 160),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.26 }),
    );
    orbit.rotation.set(1.1 + i * 0.55, 0.3 + i * 0.7, 0.25);
    world.add(orbit);
  }
  world.rotation.y = 0.05;
  world.userData = {
    routes,
    atmosphere,
    hubs: locations.length,
    connections: pairs.length,
  };
  return world;
}
export function animateConnectedWorld(world, now, energized = false) {
  const t = now / 1000;
  for (const { curve, signal, offset } of world.userData.routes) {
    signal.position.copy(curve.getPointAt((t * 0.075 + offset) % 1));
    signal.scale.setScalar(
      (energized ? 0.18 : 0.105) * (1 + Math.sin(t * 3 + offset * 20) * 0.15),
    );
  }
}
