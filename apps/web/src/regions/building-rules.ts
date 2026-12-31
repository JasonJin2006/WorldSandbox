// Render fallback only. A clipped tile feature must never become an edit domain.
type Tags = Record<string,unknown>;
const profiles = {
  default: { storey:3.2, residential:3, commercial:5, palette:[0xe0dcd7,0xd6d2ca,0xc9ced1] },
  tokyo: { storey:3.4, residential:4, commercial:7, palette:[0xd5d0c7,0xbac4cc,0xd9cabc] },
};
function positive(value:unknown) {
  const n=Number(value);
  return Number.isFinite(n) && n>0 && n<2000 ? n : 0;
}
export function buildingRule(id:string, tags:Tags, profile:keyof typeof profiles, minHeight:number) {
  let seed=2166136261;
  for (const ch of `v1:${profile}:${id}`) seed=Math.imul(seed^ch.charCodeAt(0),16777619)>>>0;
  const rule=profiles[profile];
  const use=String(tags.building ?? tags.class ?? 'unknown');
  const commercial=['retail','office','commercial','hotel'].includes(use);
  const levels=positive(tags['building:levels']) || positive(tags.levels);
  const explicit=positive(tags.height);
  const rendered=positive(tags.render_height);
  const known=explicit || rendered || levels*rule.storey;
  const estimate=(commercial?rule.commercial:rule.residential)+(seed%3)-1;
  return {grade:known<=minHeight?'C':explicit || !rendered?'B':'renderOnly', height:known>minHeight?known:minHeight+estimate*rule.storey,
    evidence:known<=minHeight?'inferred':explicit?'height':rendered?'render_height':'levels',
    color:rule.palette[seed%rule.palette.length], use, seed};
}
