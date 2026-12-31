// Content art, not interface chrome. Static paths only; no player data is interpolated.
const artwork: Record<string,string> = {
  starter_umbrella:'<path d="M80 16v85q0 13-10 13t-10-10" fill="none" stroke="#555c67" stroke-width="5"/><path d="M15 68Q25 21 80 21t65 47Q124 56 112 68Q95 56 80 68Q62 56 48 68Q30 56 15 68" fill="#344963"/><path d="M48 68Q53 30 80 21Q105 31 112 68Q95 56 80 68Q62 56 48 68" fill="#6586a1"/>',
  mk_bun:'<ellipse cx="80" cy="76" rx="56" ry="35" fill="#b76b28"/><ellipse cx="80" cy="64" rx="54" ry="35" fill="#ecad4f"/><path d="M43 42l50 52M68 32l54 53M96 31L41 83m81-39L70 97" stroke="#ffdd92" stroke-width="6"/>',
  mk_tea:'<path fill="#9b5831" d="M68 19h24v14l12 12v67H56V45l12-12z"/><path fill="#416754" d="M66 10h28v15H66z"/><path fill="#f7e8c7" d="M56 54h48v42H56z"/><circle cx="80" cy="75" r="15" fill="#e8b849"/>',
  mk_cookie:'<ellipse cx="80" cy="92" rx="44" ry="15" fill="#ac5345"/><path fill="#ba5844" d="M36 39h88v54H36z"/><ellipse cx="80" cy="39" rx="45" ry="15" fill="#f0d392"/><circle cx="80" cy="76" r="17" fill="#f0d392"/>',
  mk_crisp:'<path fill="#4c7890" d="M45 17h70l-5 46 5 48H45l5-48z"/><path stroke="#d2dbde" stroke-width="4" d="M46 25h68M46 103h68"/><ellipse cx="80" cy="62" rx="22" ry="15" fill="#f6cf75"/>',
  starter_camera: `
    <path fill="#26292c" d="M25 48h24V37H27zM103 46h24v-7h-24z"/>
    <path fill="#474b50" d="M15 45l13-6h25l8-14h36l12 14h27l9 7v55l-10 5H23l-8-6z"/>
    <path fill="#a6a9a7" d="M15 46h38l9-15h33l10 15h34v14H15z"/>
    <path fill="#232629" d="M15 59h124v43H15z"/>
    <path fill="#363a3d" d="M16 56h20v46H16z"/>
    <path fill="#737776" d="M139 46l6-1v56l-6 3z"/>
    <path fill="#272c30" d="M68 36h21v7H68z"/><path fill="#ebedea" d="M110 49h19v6h-19z"/>
    <circle cx="79" cy="74" r="35" fill="#101315"/><circle cx="76" cy="75" r="34" fill="#828689"/>
    <circle cx="76" cy="75" r="31" fill="#292d31"/><circle cx="76" cy="75" r="24" fill="#111719"/>
    <circle cx="76" cy="75" r="19" fill="#3e5867"/><path fill="#243444" d="M57 73l21 3 10-15 7 15-9 16-19-1z"/>
    <circle cx="76" cy="75" r="11" fill="#101820"/><circle cx="69" cy="67" r="5" fill="#dcecf3" opacity=".8"/>
    <circle cx="111" cy="68" r="2.5" fill="#bf694a"/>`,
  starter_phone: `
    <g transform="rotate(10 80 63)">
    <rect x="50" y="8" width="61" height="111" rx="9" fill="#84898c"/>
    <rect x="48" y="7" width="61" height="110" rx="9" fill="#1c2126"/>
    <rect x="51" y="10" width="55" height="104" rx="7" fill="#a3bdcd"/>
    <path fill="#6385a0" d="M51 65l20-17 14 14 21-23v66H51z"/>
    <path fill="#364d60" d="M51 90l18-19 9 6 28-25v55H51z"/>
    <path fill="#233546" d="M51 88l20-7 22 13 13-10v21q0 9-8 9H59q-8 0-8-9z"/>
    <circle cx="78" cy="15" r="2" fill="#242629"/>
    <path stroke="white" stroke-width="1.5" d="M69 109h20"/></g>`,
  starter_wardrobe: `
    <g transform="rotate(-9 80 64)">
    <rect x="18" y="26" width="124" height="80" rx="4" fill="#252931"/>
    <rect x="18" y="23" width="124" height="80" rx="4" fill="#495767"/>
    <path fill="#627489" d="M18 23h124L18 72z"/>
    <path fill="none" stroke="#efe8da" stroke-width="2.6" d="M46 51a6 6 0 1 1 8 6v5L31 76h46L54 62"/>
    <path stroke="#eee" stroke-width="2" d="M90 51h38M90 57h26M90 82h38"/>
    <path stroke="#eee" opacity=".6" d="M90 68h16m3 0h20M90 72h31"/></g>`,
  starter_home_voucher: `
    <g transform="rotate(8 80 64)">
    <path fill="#9b8c7d" d="M12 32h136v25a9 9 0 0 0 0 18v25H12V75a9 9 0 0 0 0-18z"/>
    <path fill="#f6ead7" d="M12 29h136v25a9 9 0 0 0 0 18v25H12V72a9 9 0 0 0 0-18z"/>
    <path fill="#b5654a" d="M12 29h91v12H12zM30 66l22-18 23 18h-6v18H55V70h-8v14H35V66z"/>
    <path stroke="#998673" stroke-dasharray="3 3" d="M104 29v68"/>
    <path stroke="#695e54" stroke-width="19" stroke-dasharray="1 2 3 1 1 2" d="M125 42v41"/></g>`,
  thu_lamp: `<circle cx="80" cy="64" r="51" fill="#976735"/><circle cx="80" cy="62" r="46" fill="#244d48" stroke="#e5bb75" stroke-width="4"/>
    <path d="M78 43v42M59 91h42M94 46v21" fill="none" stroke="#e4bd7b" stroke-width="5" stroke-linecap="round"/>
    <circle cx="94" cy="69" r="3" fill="#f7d58a"/><path d="M45 54q3-25 35-25t35 25z" fill="#70aa87"/><ellipse cx="80" cy="54" rx="35" ry="5" fill="#ffe2a3"/>`,
  thu_leaf: `<g transform="rotate(12 80 64)"><path d="M49 10h62v107L80 99l-31 18z" fill="#435e50"/><path d="M54 15h52v92L80 92l-26 15z" fill="none" stroke="#e0bf7f"/>
    <path d="M80 73Q72 60 55 52q3-18 21-19l4 13 4-13q18 1 21 19Q88 60 80 73" fill="#eab958"/>
    <path d="M80 88V70L64 46m16 24 16-24M80 70V46" fill="none" stroke="#f9dfa2" stroke-width="2"/></g>`,
  starter_city_notebook: `
    <g transform="rotate(-12 80 64)">
    <rect x="42" y="14" width="80" height="101" rx="4" fill="#43332a"/>
    <rect x="45" y="14" width="76" height="98" rx="4" fill="#f9e9cc"/>
    <rect x="39" y="10" width="80" height="99" rx="4" fill="#995237"/>
    <path fill="#b36b46" d="M47 10h68v98H47z"/>
    <path fill="#56362a" d="M102 10h5v100h-5z"/>
    <path fill="none" stroke="#e8c096" stroke-width="1.5" d="M56 76V55l7-4 6 4v21m1 0V45l6-6 7 6v31m1 0V58l6-3 6 3v18M54 77h44M60 85h32"/>
    <path fill="#4f626b" d="M65 109h8v11l-4-3-4 3z"/></g>`
};
export function inventoryArt(id:string):string | undefined {
  if (!Object.hasOwn(artwork,id)) return;
  return '<svg aria-hidden="true" viewBox="0 0 160 128">'+artwork[id]+'</svg>';
}
