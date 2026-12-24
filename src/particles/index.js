// Opt-in particles module: float targets, GPGPU particles, springs, verlet chain, Rapier
// and instancing helpers. The default import never reaches this file, and the Rapier adapter
// stays outside the package entries by design.
export { createParticles, curl } from './particles.js';
export { createPingPongTargets, detectFloatTargets } from './targets.js';
export { createSpring, createVerlet } from './physics.js';
export { createInstanced } from './instancing.js';
