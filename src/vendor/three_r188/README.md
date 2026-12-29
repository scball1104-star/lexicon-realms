# three.js r188 (0.188.0), the WebGPU path only

Used only behind `?gfx=hd&gpu=webgpu` (gfxwebgpu lane, 2026-12-26). index.html maps the game's
`src/vendor/three/three.module.min.js` (r170) to `three_gpu.js` here only with that sub-flag and a browser with
`navigator.gpu`, so the game never loads two copies of three.js, and the flag off or plain `?gfx=hd` fetch nothing in
this folder (qa/tests/gfxwebgpu.test.mjs).

Source: the npm package `three@0.188.0`, tarball 4,490,394 bytes,
integrity `sha512-GaivmqgAanchd5Jcw3qV2BY6HwWjkJsYDIuG7MHFNAiVFqrJJjgUtZR+wfCNNIfoWb7pFGcI5nywzfeyvCamYg==`
(staged by the gfx lane at D:/LQOnline/roadmap/notes/gfx/three_r188, nothing downloaded here). MIT licence: LICENSE.

Kept: build/three.core.js, three.module.js, three.nodes.js, three.webgpu.js, three.tsl.js unchanged, and six addons
(examples/jsm) with one change each: their `three/webgpu` and `three/tsl` imports rewritten to relative paths to the
files above (this game has no import map for bare names). `three_gpu.js` is ours: the r188 classic classes plus the
WebGPU ones under the one namespace the game imports (`import * as THREE`), with WebGPU's PMREMGenerator and
CubeRenderTarget (as WebGLCubeRenderTarget) standing in for the WebGL ones.

sha512 (base64) of each file as kept here:

| file | sha512 |
|---|---|
| LICENSE | 6WQ5z0fp1Anyd8V36qrenGZx5LASkZf4owisuVeHMy4S0ZH/A718SdJDfHa+d+32sEKHsXWpZ/rGJEolSaYNSw== |
| addons/lighting/ClusteredLighting.js | e8rVuOjHN6koUgV5ENaZnxHY6aOrloJD8BpnON3kkWOtuwHfaIzqP2YIJsLu+fTCPoCzX8QGnIhwd5r4zzUjvQ== |
| addons/tsl/display/BloomNode.js | ZUXOQLnkNqTQQNIztGdjSMJQkBTmLpZ//V9pNlA7LaWqJoJrfgwhBn2q2QfOjaJP7ql0bPrb9/k0wE5oF6gUcw== |
| addons/tsl/display/FXAANode.js | 322GhV/dGaJL+3FvTvrtQBD3WMp6YvbRDGkFlcUyZKaXnSNwP8FYM5HXAq9uonjm9xoAl6IQVzjwgHJ+QTYjMQ== |
| addons/tsl/display/GTAONode.js | c9bPkWISgOjbn1jQqzzWnFil3VgPshkf/hM089zOiU3i+dWquIeTHeCeYMwYHwOFRsajlZ8i46TNOl1PInxCQA== |
| addons/tsl/display/GodraysNode.js | eQ3xO/jePtIqQuZ8sV/XTn4ht8uvEkXSodpl/uCv2ZqhFo7wBBGdxHANniSs7cKwDTzjCd/EhFdCux/jbJ5kKw== |
| addons/tsl/lighting/ClusteredLightsNode.js | ZJ1N+kMd6m4xDd3SapHfqdoth8fGeBWifUuM7vKDhCF0vOa4l/dNimiLqkRKVGlWVHN6sj5pAD5wCTH5GJg/NA== |
| three.core.js | zKPRNfamCJk34jhIZ1rUUfvCU4mCcj7FOp8cAXGHwe/A3S2PRA/nqZUO5XAUFdYhmgYq0fXaa5ln8+wkZYaY7g== |
| three.module.js | 42Lca+RcsLbPo1ZTRSYC1hDeYGyqhSUFobljfnQ8mhXxTLrPKzL161XJmNs6ATJInam0bSPze5zNX6SWm9yPyA== |
| three.nodes.js | nsUvOgjvh81pIu3E+BWAPUQLToX0SgD72i7CknlW+WN5JxWASQzcmzIccLNUhExrPgjx6gomGE8lw3yssdUiCA== |
| three.tsl.js | QGLm0qBZq6ASYV88KdB2xMyzvRN8sFLfQMRJDm6smIifAIb0BH9vSm/ox1SOC5hy1C6DYajZeLTC+eNGEFlJZQ== |
| three.webgpu.js | HsS+SIVnJbrXPwkDAcXEwnegMMkUkrb1rlvzzdI+N8APaTxp5HzCsWStbzAbRn0kfvOg3WNr9vWvYjoYAYe4Mw== |
| three_gpu.js | 2KqqlqnFlhU7rQrKuunAabxTqlQFQO79Is7qAYcRxSOYmVYE5dQT94YJc6ov5OKHehgvYFDozKqp8r08gZxtpw== |
