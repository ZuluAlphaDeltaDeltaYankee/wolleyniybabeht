// Baby In Yellow / UE5: the translated light-grid compaction shader stores
// an R16_UINT UAV as one u32 per element. ReflectionEnvironment reads the same
// buffer as packed u16s, producing 64-pixel tiles of incorrect reflections.
// Patch only this known shader; atomics preserve adjacent 16-bit elements
// written concurrently by separate GPU invocations. No quality settings change.
(() => {
  const stores = [
    'u1[bitcast<u32>(r1.w)] = bitcast<vec4<u32>>(bitcast<vec4<u32>>(r2.xxxx)).x;',
    'u1[bitcast<u32>(r1.y)] = bitcast<vec4<u32>>(bitcast<vec4<u32>>(r1.zzzz)).x;'
  ];
  const declaration = '@group(1) @binding(181) var<storage, read_write> u1: array<u32>;';
  const helper = `
fn uew_store_light_index(index: u32, value: u32) {
    let word = index >> 1u;
    if (word >= arrayLength(&u1)) { return; }
    let shift = (index & 1u) * 16u;
    let mask = 0xFFFFu << shift;
    var previous = atomicLoad(&u1[word]);
    loop {
        let packed = (previous & ~mask) | ((value & 0xFFFFu) << shift);
        let result = atomicCompareExchangeWeak(&u1[word], previous, packed);
        if (result.exchanged) { break; }
        previous = result.old_value;
    }
}
`;
  const previousPatch = window.uewShaderPatch;
  window.uewShaderPatch = code => {
    if (previousPatch) code = previousPatch(code) || code;
    if (!code.includes(declaration) || !stores.every(s => code.includes(s)) ||
        !code.includes('@compute @workgroup_size(4, 4, 4)')) return code;
    code = code.replace(declaration, declaration.replace('array<u32>', 'array<atomic<u32>>'));
    code = code.replace(stores[0], 'uew_store_light_index(bitcast<u32>(r1.w), bitcast<u32>(r2.x));');
    code = code.replace(stores[1], 'uew_store_light_index(bitcast<u32>(r1.y), bitcast<u32>(r1.z));');
    console.log('[render-fix] packed R16_UINT light-grid index writes enabled');
    return code.replace('diagnostic(off, derivative_uniformity);', 'diagnostic(off, derivative_uniformity);' + helper);
  };
})();
