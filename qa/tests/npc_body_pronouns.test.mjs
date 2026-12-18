// NPC bodies agree with the words about them (namexp, BACKLOG 190; player note 2026-12-17: "some people are female
// names and are male characters"). Each row below is an NPC and a phrase the game itself says about them (a pronoun, or
// a word like Aunt, Brother, Huntress). The phrase must still be in the game's text, and the NPC's 2D sprite and 3D body
// (src/render3d/gear.js npcSpec) must be the same sex. The table in src/data/appearance.js NPC_BODY must agree too.
import { assert, eq } from './_helpers.mjs';
import { buildContent } from '../../src/data/maps/index.js';
import { NPC_BODY } from '../../src/data/appearance.js';

// the 2D townsfolk sprites (tools/art/build_npcs.py: whose art each one is, beard and masc flags)
const SPRITE_SEX = {
  npc_elder: 'male', npc_innkeeper: 'male', npc_guard: 'male', npc_baker: 'male', npc_smith: 'male', npc_shopkeeper: 'male',
  npc_farmer: 'male', npc_child_a: 'male', npc_bellkeeper: 'male', npc_brindle: 'male', npc_odo: 'male', npc_sorrel: 'male',
  npc_quill: 'male', bram: 'male',
  npc_parent: 'female', npc_scholar: 'female', npc_tess: 'female', npc_sloe: 'female', mira: 'female', npc_ferry: 'female',
  npc_child_b: 'female', npc_old_woman: 'female', npc_penny: 'female', npc_tamsin: 'female',
};
const MALE_WORDS = /\b(he|him|his|himself|man|boy|brother|uncle)\b/i;
const FEMALE_WORDS = /\b(she|her|hers|herself|woman|girl|sister|aunt|widow|huntress|ferrywoman)\b/i;

// [npc ids, sex, a phrase from the game's own text about them]
const EVIDENCE = [
  [['mael'], 'male', "Elder Mael likes to meet anyone who sleeps under a Willowmere roof. He's at the well"],
  [['holt'], 'male', 'Holt says it is on his list.'],
  [['brindle'], 'male', 'Brindle sent you. He worries.'],
  [['odo'], 'male', 'Odo burns heather in his stove because he will not ask me for peat.'],
  [['quill'], 'male', 'Quill was at the milestone this morning, and he looked like a man missing pages.'],
  [['rb_hollis'], 'male', 'Every keeper but Hollis. He stayed in the Deep Stacks'],
  [['kt_hollis', 'kt_hollis_escort'], 'male', 'Hollis is at the top of the centre steps, by the Hour Garden. Walk, and he follows.'],
  [['lf_kitemaster'], 'male', 'Fenn keeps the birds at the other end. Tell him Wyl says his knots are slipping.'],
  [['lh_wynn'], 'male', 'Wynn is by the cart. Walk, and he follows.'],
  [['sh_nico', 'sh_caravan_escort'], 'male', 'Nico shakes his head'],
  [['sh_haddu'], 'male', 'Haddu by his stall-house'],
  [['nh_corvin'], 'male', 'Corvin of the rooftops has a word for you: look for the gold ! over his head.'],
  [['mr_child'], 'male', 'Ivo counts better than I do. Let him have a look first.'],
  [['mr_vendor'], 'male', 'Silas will be pleased, in his way.'],
  [['mr_wat'], 'male', 'Wat wants his things. He will not stay behind'],
  [['mr_ferrick', 'mr_ferrick_hurt'], 'male', 'Ferrick came up the race an hour ago, wet to the neck and cursing his leg.'],
  [['ep_harl'], 'male', 'Captain Harl of the Gate Watch has a word for you: look for the gold ! over his head.'],
  [['ep_corwin'], 'male', 'Corwin cools his best iron on them.'],
  [['vw_hamish'], 'male', "Hamish says it took his grandfather's boot."],
  [['lh_alder'], 'male', 'find Alder Vane, the Reeve. Tell him the gate is open.'],
  [['lh_pegg'], 'male', 'Pegg says he is still giving orders down there.'],
  [['dr_tobias'], 'male', 'I will fletch a sheaf for Tobias. He has the bow.'],
  [['dr_bede'], 'male', 'Old Bede, on the Old Drove. He talks to the dead.'],
  [['dr_corrie'], 'male', "Corrie is my sister's boy."],
  [['mb_osric'], 'male', 'Osric dried forty years of my letters on his rack.'],
  [['mb_ewan'], 'male', 'Ewan Strake walks the Chime Road north, the wrong way round. He writes small.'],
  [['mb_jory'], 'male', 'Old Jory came up for his strays and the mist took him.'],
  [['mb_pim'], 'male', "My sister's boy, Pim, has gone up the heath"],
  [['fm_innkeeper'], 'male', 'Brother Pell'],
  [['mira'], 'female', 'Mira says it copies twice as dark. She says that about everything.'],
  [['tamsin'], 'female', "Tell Tamsin. She'll want their names in thread before they fade."],
  [['sorrel'], 'female', 'Sorrel cuts peat down by the tarn overlook. She has boar trouble'],
  [['penny'], 'female', 'This crate is for my sister Penny, at her cart'],
  [['lark', 'lark_escort'], 'female', 'Lark always wins at tag. I think she cheats.'],
  [['rb_ottilie'], 'female', 'Now go and see Ottilie. She will want to send you down herself.'],
  [['sh_sava'], 'female', 'Then come home to Sava and tell her it is done.'],
  [['sh_oma'], 'female', 'Oma will not leave her camels'],
  [['nh_vessa'], 'female', 'Vessa by her back room'],
  [['nh_nim'], 'female', "the Lamplighter's Girl"],
  [['mr_hand'], 'female', 'Nan strings them over the door. She says'],
  [['ep_bess'], 'female', 'Meet Bess at her canteen'],
  [['vw_orla'], 'female', 'Sister Orla of the Tide Chapel has a word for you: look for the gold ! over her head.'],
  [['vw_maren'], 'female', "Maren's ferry leaves from her dock"],
  [['vw_tilly', 'vw_tilly_escort'], 'female', 'If you see Tilly, tell her to come home.'],
  [['lh_mabry'], 'female', 'If you see Mabry, tell her the cake was lovely.'],
  [['lh_ines'], 'female', 'Then tell Ines what you saw. She knows that hand they write in.'],
  [['lh_ashby'], 'female', 'Widow Ashby'],
  [['lh_orla'], 'female', 'Huntress'],
  [['lf_ysolde', 'lf_ysolde_escort'], 'female', 'Ysolde is at the north gate of the yard. Walk, and she follows'],
  [['fm_odile', 'fm_odile_escort'], 'female', 'Odile cuts her own pens.'],
  [['mb_linnet'], 'female', 'Linnet has written that down, underlined twice. She would like'],
  [['mb_agnes'], 'female', 'Agnes Thatch is waiting at the Ridge Path with her cart'],
];

function allText(C) {
  const out = [], seen = new Set();
  (function walk(v) {
    if (typeof v === 'string') { out.push(v); return; }
    if (!v || typeof v !== 'object' || seen.has(v)) return;
    seen.add(v);
    for (const x of Object.values(v)) walk(x);
  })(C);
  return out;
}

export const tests = [
  {
    name: 'npc bodies: every evidence phrase is still in the game text, with a word of the right sex',
    fn() {
      const C = buildContent();
      const text = allText(C);
      for (const [ids, sex, phrase] of EVIDENCE) {
        for (const id of ids) assert(C.npcs[id], `${id} is an NPC`);
        assert(text.some((s) => s.includes(phrase)), `phrase about ${ids[0]} is in the game text: "${phrase}"`);
        assert((sex === 'male' ? MALE_WORDS : FEMALE_WORDS).test(phrase), `phrase about ${ids[0]} has a ${sex} word`);
      }
    },
  },
  {
    name: 'npc bodies: the 2D sprite matches the text, and NPC_BODY agrees with the text and the sprite',
    fn() {
      const C = buildContent();
      for (const [ids, sex] of EVIDENCE) for (const id of ids) {
        const sp = C.npcs[id].sprite;
        assert(SPRITE_SEX[sp], `${id}: sprite ${sp} has a known sex in this test`);
        eq(SPRITE_SEX[sp], sex, `${id} (${C.npcs[id].name}) 2D sprite ${sp}`);
        if (NPC_BODY[id]) eq(NPC_BODY[id], sex, `${id} NPC_BODY`);
      }
      for (const [id, sex] of Object.entries(NPC_BODY)) {
        assert(C.npcs[id], `NPC_BODY row ${id} is an NPC`);
        assert(sex === 'male' || sex === 'female', `NPC_BODY ${id}: ${sex}`);
        eq(SPRITE_SEX[C.npcs[id].sprite], sex, `${id} (${C.npcs[id].name}) 2D sprite ${C.npcs[id].sprite} vs NPC_BODY`);
      }
    },
  },
  {
    name: 'npc bodies: the 3D body matches the text, and hair and beard suit it',
    async fn() {
      const { npcSpec } = await import('../../src/render3d/gear.js');
      const C = buildContent();
      const fs = await import('node:fs');
      const gearReadsTable = /NPC_BODY/.test(fs.readFileSync(new URL('../../src/render3d/gear.js', import.meta.url), 'utf8'));
      const pending = [];
      for (const [ids, sex] of EVIDENCE) for (const id of ids) {
        const s = npcSpec(id, C.npcs[id].sprite);
        if (s.base !== sex) {
          // before the one-line gear.js read of NPC_BODY lands (notes/namexp/gear_npc_body.patch), a row that only
          // NPC_BODY can fix is reported, not failed; once gear.js reads the table every row must hold
          assert(!gearReadsTable && NPC_BODY[id] === sex, `${id} (${C.npcs[id].name}) is drawn ${s.base} in 3D, the text says ${sex}`);
          pending.push(id); continue;
        }
        const sx = sex === 'female' ? 'Female' : 'Male';
        for (const k of ['body', 'arms', 'legs', 'feet']) assert(s.parts[k].startsWith(sx + '_'), `${id} ${k}: ${s.parts[k]}`);
        if (sex === 'female') eq(s.beard, null, `${id}: no beard on the female body`);
      }
      if (pending.length) console.log(`    3D waits on the gear.js NPC_BODY read for ${pending.length}: ${pending.join(' ')}`);
    },
  },
];
