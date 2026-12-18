// The training range's look (BACKLOG 167, the approved "lab bench"): the Lantern window colours and the game's own serif.
export const RANGE_CSS = `
@font-face { font-family: RealmRange; src: url(assets/fonts/lr_map_serif.woff); font-display: swap; }
#lr-range { --ink:#07060d; --bh:#e0b468; --br:#a87b3c; --bl:#5e3f1c; --gilt:#f9d77a; --text:#f3ead2; --dim:#b9b2cc; --good:#9fdc92; --bad:#ff9a85; --amber:#ffb347;
  position: fixed; inset: 0; z-index: 33; display: flex; flex-direction: column; background: #0b0914 linear-gradient(#16122b, #0b0914 600px) no-repeat; color: var(--text);
  font: 16px/1.45 "Segoe UI", system-ui, -apple-system, Roboto, sans-serif; overflow-wrap: anywhere; outline: none; -webkit-user-select: none; user-select: none;
  padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left); -webkit-text-size-adjust: 100%; }
#lr-range * { box-sizing: border-box; }
#lr-range [hidden] { display: none !important; }
#lr-range h2, #lr-range h3, #lr-range h4 { font-family: RealmRange, Georgia, serif; color: var(--gilt); margin: 0; line-height: 1.2; font-weight: 700; }
#lr-range h2 { font-size: 24px; } #lr-range h3 { font-size: 20px; } #lr-range h4 { font-size: 17px; margin: 14px 0 6px; }
#lr-range p { margin: 6px 0; }
#lr-range .dim { color: var(--dim); font-size: 14px; } #lr-range .good { color: var(--good); } #lr-range .bad { color: var(--bad); } #lr-range .warn { color: var(--amber); }
#lr-range .panel { position: relative; padding: 14px; border: 2px solid var(--br); border-color: var(--bh) var(--bl) var(--bl) var(--bh); outline: 1px solid var(--ink); outline-offset: -1px;
  background: linear-gradient(var(--gilt),var(--gilt)) 2px 2px/5px 5px no-repeat, linear-gradient(var(--gilt),var(--gilt)) calc(100% - 2px) 2px/5px 5px no-repeat, linear-gradient(var(--gilt),var(--gilt)) 2px calc(100% - 2px)/5px 5px no-repeat, linear-gradient(var(--gilt),var(--gilt)) calc(100% - 2px) calc(100% - 2px)/5px 5px no-repeat, linear-gradient(#29254c,#100e1d); }
#lr-range button { font: inherit; color: inherit; cursor: pointer; touch-action: manipulation; -webkit-tap-highlight-color: transparent; }
#lr-range .b { overflow-wrap: normal; min-height: 44px; min-width: 44px; padding: 6px 12px; border: 2px solid; border-color: var(--bh) var(--bl) var(--bl) var(--bh); outline: 1px solid var(--ink); border-radius: 0; background: linear-gradient(#363244,#16131d); color: var(--text); line-height: 1.2; }
#lr-range .b:hover { filter: brightness(1.18); }
#lr-range .b.on, #lr-range .b.hot { background: linear-gradient(#c07a34,#5a2b12); color: #fff8e0; } #lr-range .b.go { background: linear-gradient(#2e543a,#111d15); } #lr-range .b.close { background: linear-gradient(#70262b,#2a0e13); color: #fff8e0; flex: none; }
#lr-range .b:disabled { opacity: .4; cursor: default; filter: none; }
#lr-range button:focus-visible { outline: 3px solid #fff4c8; outline-offset: 1px; }
#lr-range .ic { display: inline-block; flex: none; image-rendering: pixelated; vertical-align: middle; }
#lr-range .useline { display: none; }
#lr-range .top { flex: none; display: flex; align-items: center; gap: 12px; padding: 6px 12px; border-bottom: 2px solid var(--br); background: #100e1d; }
#lr-range .top h2 { flex: none; } #lr-range .use { flex: 1; min-width: 0; font-size: 14px; color: var(--dim); line-height: 1.25; } #lr-range .use b { color: var(--text); }
#lr-range .mtabs { display: none; }
#lr-range .B { flex: 1; min-height: 0; width: 100%; max-width: 1480px; margin: 0 auto; display: grid; grid-template-columns: minmax(340px,5fr) 7fr; gap: 10px; padding: 10px 12px; }
#lr-range .col1, #lr-range .col2 { min-width: 0; min-height: 0; overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain; touch-action: pan-y; -webkit-overflow-scrolling: touch; scrollbar-color: var(--br) #100e1d; scrollbar-width: thin; }
#lr-range .col2 { display: grid; gap: 10px; align-content: start; }
#lr-range .col2 > *, #lr-range .two > * { min-width: 0; }
#lr-range .two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; align-items: start; }
#lr-range .seg { display: flex; flex-wrap: wrap; gap: 6px; } #lr-range .lab { display: block; font-size: 13px; color: var(--dim); } #lr-range .pick { margin: 8px 0; } #lr-range .pick .lab { margin-bottom: 3px; } #lr-range .picks { display: flex; flex-wrap: wrap; gap: 0 22px; }
#lr-range .whead { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; } #lr-range .whead > .b { flex: none; }
#lr-range .classes { display: grid; grid-template-columns: repeat(5,1fr); gap: 6px; margin: 8px 0; } #lr-range .classes .b { display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 5px 1px; font-size: 13px; }
#lr-range .tabs2 { margin: 10px 0 6px; } #lr-range .tabs2 .b { flex: 1; }
#lr-range .tracks { display: grid; grid-template-columns: repeat(3,1fr); gap: 6px; margin: 8px 0; } #lr-range .tracks .b { padding: 5px 2px; background: linear-gradient(#29254c,#100e1d); } #lr-range .tracks .b.weak { background: linear-gradient(#4f2e70,#1b1130); } #lr-range .tracks .b.on { background: linear-gradient(#c07a34,#5a2b12); }
#lr-range .tracks b { display: block; font-size: 14px; } #lr-range .tracks small { font-size: 12px; }
#lr-range .node { display: flex; gap: 10px; align-items: center; padding: 8px 0; border-top: 1px solid #a87b3c55; } #lr-range .node .nt { flex: 1; min-width: 0; } #lr-range .node b { color: var(--text); } #lr-range .node.have b { color: var(--gilt); } #lr-range .node i { font-style: normal; font-size: 12px; color: var(--amber); margin-left: 8px; } #lr-range .node p { margin: 2px 0 0; font-size: 14px; color: var(--dim); } #lr-range .node .kind { font-size: 13px; color: var(--dim); } #lr-range .node .lvl { display: block; font-size: 12px; color: var(--amber); } #lr-range .node > .b { flex: none; width: 84px; padding: 4px; }
#lr-range .step { display: flex; align-items: center; flex: none; } #lr-range .step span { min-width: 36px; text-align: center; font-variant-numeric: tabular-nums; } #lr-range .step .b { padding: 0; font-size: 20px; }
#lr-range .ft { font-variant-numeric: tabular-nums; } #lr-range .was, #lr-range .same { color: var(--dim); } #lr-range .dl { font-size: .85em; } #lr-range .bigft .ft, #lr-range .bigft > b { font-size: 24px; } #lr-range .bigft b { font-family: RealmRange, Georgia, serif; }
#lr-range .dr > div { display: flex; justify-content: space-between; gap: 10px; padding: 4px 0; border-top: 1px solid #a87b3c44; font-size: 15px; } #lr-range .dr .ic { margin-right: 6px; } #lr-range .dr .ft { text-align: right; flex: none; max-width: 58%; } #lr-range .dr small { display: block; color: var(--dim); font-size: 13px; }
#lr-range .notes { margin: 6px 0; padding-left: 18px; font-size: 14px; color: var(--dim); } #lr-range .notes li { margin: 3px 0; }
#lr-range .diff { min-height: 92px; } #lr-range .prog { height: 8px; background: var(--ink); border: 1px solid var(--bl); margin: 8px 0; } #lr-range .prog span { display: block; height: 6px; width: 0; background: var(--amber); }
#lr-range .bignum b { font: 700 34px/1.1 RealmRange, Georgia, serif; color: var(--gilt); display: block; font-variant-numeric: tabular-nums; } #lr-range .bignum > span:last-child { font-size: 14px; color: var(--dim); }
#lr-range .fig { margin: 8px 0 0; } #lr-range .fig figcaption { display: flex; gap: 16px; font-size: 13px; color: var(--dim); } #lr-range .lg::before { content: ""; display: inline-block; width: 18px; border-top: 3px solid var(--amber); vertical-align: middle; margin-right: 6px; } #lr-range .lg.dash::before { border-top: 2px dashed var(--text); } #lr-range .chart { display: block; width: 100%; height: 130px; }
#lr-range .prow, #lr-range .hrow { display: grid; width: 100%; min-height: 44px; background: none; border: 0; border-top: 1px solid #a87b3c44; text-align: left; padding: 4px 2px; align-items: center; gap: 2px 8px; font-size: 15px; }
#lr-range .prow { grid-template-columns: 26px 1fr auto; } #lr-range .prow:hover, #lr-range .hrow:hover { background: #ffffff12; } #lr-range .pv, #lr-range .hv { font-variant-numeric: tabular-nums; white-space: pre; } #lr-range .pv { font-size: 14px; color: var(--dim); } #lr-range .pb { grid-column: 2/4; height: 5px; background: var(--ink); } #lr-range .pb span { display: block; height: 5px; background: var(--amber); }
#lr-range .hrow { grid-template-columns: 1fr auto auto; } #lr-range .hv { font-weight: 700; } #lr-range .hv.crit { color: var(--amber); } #lr-range .why { font-size: 13px; color: var(--dim); text-decoration: underline; }
#lr-range .empty::after { content: "Nothing yet. Press a skill."; color: var(--dim); font-size: 14px; }
#lr-range .sum { display: grid; grid-template-columns: 1fr auto; gap: 2px 8px; padding: 6px 0; border-top: 1px solid #a87b3c44; font-size: 15px; } #lr-range .sum .tb { grid-column: 1/3; height: 6px; background: var(--ink); } #lr-range .sum .tb span { display: block; height: 6px; background: #8cc283; } #lr-range .sum .sd { grid-column: 1/3; font-size: 14px; color: var(--dim); }
#lr-range .bar { display: grid; grid-template-columns: repeat(8,1fr); gap: 6px; margin: 8px 0; } #lr-range .sk { position: relative; display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 7px 2px 5px; background: linear-gradient(#4f2e70,#1b1130); min-height: 76px; } #lr-range .sk .nm { font-size: 13px; line-height: 1.15; text-align: center; } #lr-range .sk .kb { position: absolute; left: 4px; top: 2px; font-size: 11px; color: var(--dim); }
#lr-range .icw { position: relative; width: 36px; height: 36px; } #lr-range .cd { position: absolute; left: 0; right: 0; bottom: 0; height: 0; background: rgba(7,6,13,.72); } #lr-range .cdn { position: absolute; inset: 0; display: grid; place-items: center; font-weight: 700; font-size: 15px; text-shadow: 0 0 3px #000, 0 0 3px #000; } #lr-range .sk.busy .nm { color: var(--dim); } #lr-range .sk.hot { box-shadow: 0 0 0 2px var(--amber); }
#lr-range .status { min-height: 48px; font-size: 14px; color: var(--dim); padding: 6px 0 0; } #lr-range .ctl { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; } #lr-range .stage { display: block; width: 100%; height: 190px; border: 2px solid var(--bl); margin-top: 8px; touch-action: pan-y; }
#lr-range .strip { display: none; }
#lr-range .arow { display: grid; grid-template-columns: 26px 1fr auto; gap: 2px 8px; align-items: center; padding: 5px 0; border-top: 1px solid #a87b3c44; font-size: 15px; } #lr-range .arow small { display: block; font-size: 13px; color: var(--dim); } #lr-range .arow .split, #lr-range .arow .sd { grid-column: 2/4; }
#lr-range .split { display: flex; height: 6px; background: var(--ink); } #lr-range .split span { display: block; height: 6px; background: var(--amber); } #lr-range .split .oth { background: #7fc3e8; } #lr-range .arow .sd { font-size: 13px; color: var(--dim); }
#lr-range .sum.buff .tb span { background: #c9a6f0; } #lr-range .areabox { margin: 8px 0; } #lr-range .areabox p { margin: 4px 0; }
#lr-range .shade { position: absolute; inset: 0; z-index: 2; background: rgba(7,6,13,.7); display: grid; place-items: center; padding: 12px; }
#lr-range .page, #lr-range .sheet { width: min(600px,100%); max-height: calc(100dvh - 24px); overflow: auto; touch-action: pan-y; overscroll-behavior: contain; }
#lr-range .page { background: linear-gradient(#eadbb6,#d3bf92); color: #3a2618; border: 2px solid #8a6a40; outline: 2px solid var(--ink); padding: 16px; }
#lr-range .page h3 { color: #9a2f22; font-size: 24px; } #lr-range .page p, #lr-range .page li { font-size: 15px; margin: 4px 0; } #lr-range .phead { display: flex; justify-content: space-between; gap: 10px; position: sticky; top: -16px; z-index: 1; margin: -16px -16px 0; padding: 16px 16px 6px; background: #eadbb6; } #lr-range .sheet .phead { top: -14px; margin: -14px -14px 0; padding: 14px 14px 6px; background: #29254c; } #lr-range .page ul { margin: 4px 0; padding-left: 20px; }
#lr-range .math { margin: 10px 0; } #lr-range .msec { margin-top: 8px; border-bottom: 1px solid #8a6a40; } #lr-range .msec b { font-family: RealmRange, Georgia, serif; font-size: 17px; } #lr-range .msec span { font-size: 13px; color: #6b4827; margin-left: 8px; }
#lr-range .mrow { display: grid; grid-template-columns: 1fr auto 84px; gap: 8px; padding: 3px 0; font-size: 15px; } #lr-range .mrow small { display: block; font-size: 13px; color: #6b4827; } #lr-range .op, #lr-range .run { font-variant-numeric: tabular-nums; text-align: right; white-space: nowrap; } #lr-range .run { font-weight: 700; } #lr-range .mrow.lost { background: #9a2f2226; }
#lr-range .mtot { display: flex; justify-content: space-between; align-items: baseline; border-top: 3px double #8a6a40; margin-top: 8px; padding-top: 6px; } #lr-range .mtot b { font: 700 24px RealmRange, Georgia, serif; color: #9a2f22; } #lr-range .page .fine { font-size: 13px; color: #6b4827; }
#lr-range .say { position: absolute; left: 50%; bottom: 20px; transform: translateX(-50%); z-index: 3; background: #100e1d; border: 2px solid var(--bh); padding: 10px 16px; width: max-content; max-width: calc(100vw - 24px); opacity: 0; pointer-events: none; transition: opacity .15s; } #lr-range .say.on { opacity: 1; }
#lr-range .wait { margin: auto; text-align: center; padding: 20px; }
@media (max-width: 1100px) and (min-width: 821px) { #lr-range .two { grid-template-columns: 1fr; } #lr-range .bar { grid-template-columns: repeat(4,1fr); } }
@media (max-width: 820px), (max-height: 520px) {
  #lr-range .useline { display: block; }
  #lr-range .top { padding: 6px 8px; gap: 6px; } #lr-range .top h2, #lr-range .top .use { display: none; } #lr-range .mtabs { display: flex; flex: 1; gap: 6px; min-width: 0; } #lr-range .mtabs .b { flex: 1; padding: 4px 6px; }
  #lr-range .B { grid-template-columns: 1fr; padding: 8px; } #lr-range .B[data-tab=build] .col2, #lr-range .B[data-tab=fight] .col1 { display: none; } #lr-range .panel { padding: 12px 10px; }
  #lr-range .strip { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 8px; background: #100e1d; border-top: 2px solid var(--bh); padding: 5px 8px; font-size: 14px; min-height: 56px; line-height: 1.25; } #lr-range .strip.off { display: none; } #lr-range .sl { flex: 1; min-width: 0; } #lr-range .sl b { display: block; } #lr-range .say { bottom: 70px; }
  #lr-range .mrow { grid-template-columns: 1fr auto 70px; gap: 6px; }  #lr-range .stage { height: 160px; } }
@media (max-width: 620px) { #lr-range .two { grid-template-columns: 1fr; } #lr-range .bar { grid-template-columns: repeat(4,1fr); } #lr-range .hrow { font-size: 14px; } }
@media (prefers-reduced-motion: reduce) { #lr-range .say { transition: none; } }
`;
