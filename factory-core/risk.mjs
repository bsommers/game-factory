// Risk class of every capability: read (no side effects), write (creates/changes files), exec (runs a
// project's scripts or an external program), net (talks to the network; may also write).
// A capability missing here is treated as `exec` (most restrictive useful default) and fails test/trust.test.mjs.
const G = (risk, names) => Object.fromEntries(names.split(/\s+/).filter(Boolean).map((n) => [n, risk]));
export const RISK = {
  ...G('net', 'godot.export-templates library.blobs-fetch library.blobs-publish library.install library.publish meshy.generate meshy.import meshy.status registry.add registry.refresh remote.doctor remote.run textures.fetch'),
  ...G('exec', 'godot.detect godot.export godot.import-check godot.shot godot.test img2model.build img2model.silhouette img2model.verify models.blender-check package.shells package.standalone parity.run project.run render.trace swarm.plan textures.from-image web.botplay web.serve web.sheet web.validate-level web.verify'),
  ...G('write', 'anim.import anim.merge clients.generate guide.index guide.install guide.plan kits.add level3d.bake library.add library.attribution library.blobs-pack library.index library.license-set library.new meshy.mcp-intake meshy.rig-map meshy.split models.convert models.generate models.print-prep nav.bake project.new project.solo project.swarmify project.sync registry.remove styles.apply swarm.track textures.variant'),
  ...G('read', 'ai3d.simulate ai3d.validate anim.inspect anim.sample animgraph.simulate animgraph.validate boss3d.balance boss3d.fairness boss3d.simulate boss3d.validate camera3d.simulate camera3d.validate combat3d.simulate combat3d.validate docs.learnings fighter.simulate fighter.validate guide.check guide.explain guide.route guide.show guide.skills kits.list kits.show languages.list languages.show level3d.validate library.ip-review library.license-audit library.validate library.verify limb3d.simulate limb3d.validate locomotion3d.report locomotion3d.simulate locomotion3d.validate meshy.mcp-doctor meshy.verify models.formats models.inspect models.verify registry.list registry.search registry.show render.info styles.list styles.recommend styles.show styles.validate swarm.next swarm.status textures.audit vfx3d.sample vfx3d.validate'),
};
export const RISKS = ['read', 'write', 'exec', 'net'];
export const riskOf = (name) => RISK[name] || 'exec';
