/// <reference types="vite/client" />
import type * as maplibregl from 'maplibre-gl';
import { residences, REGIONS, getRegionById, stops, nearestStop, boardingRadius, transitCoverage, transitLine, type Stop } from '@worldsandbox/world-schema';
import { nearbyPlaces,resolvePlace } from './tiles/place-layer';
import type { TilePlace,NearbyPlace } from './tiles/place-data';
import { GLOBAL_PRESETS, type GlobalWhiteboxRegion } from './regions/global-whitebox';
import type { RegionController, RegionLandmark } from './regions/types';
import {
  createPastelMapStyle,
  ensureTileArchives,
  getTileSourceAttribution,
  isOfflineOnly,
  registerWorldTileProtocol,
  setOfflineOnly,
} from './tile-source';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const globalId = 'global-whitebox';
const EARTH_CIRC = 40075016.686;
const MIN_ZOOM = 1.5;
const MAX_ZOOM = 18.0;

type Point = { x: number; z: number };
export interface GeoTarget {
  name: string;
  lat: number;
  lon: number;
}
interface MapOptions {
  regions: Record<string, RegionController>;
  globalRegion: GlobalWhiteboxRegion;
  player: () => Point & { region: string; lat: number; lon: number };
  others: () => Point[];
  revisions: (id: string) => any[];
  loadRevisions: (id: string) => Promise<void>;
  browse: (id: string, place?: RegionLandmark, geo?: GeoTarget) => void;
  travel: (to:Stop,goal:GeoTarget) => void;
  guide: (from:Stop,to:Stop,goal:GeoTarget) => void;
  returnToPlayer:()=>void;
  chooseHome:(unit:string)=>void;
  close: () => void;
  notify: (message: string) => void;
}

export function regionName(id: string) {
  const info = getRegionById(id);
  return id === 'nl-amsterdam' ? info.cityName : info.districtName;
}

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}

function wrapNormX(nx: number) {
  return ((nx % 1) + 1) % 1;
}

function lonToNormX(lon: number) {
  return wrapNormX((lon + 180) / 360);
}

function latToNormY(lat: number) {
  const rad = (clamp(lat, -85.0511, 85.0511) * Math.PI) / 180;
  return (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2;
}

function normXToLon(nx: number) {
  return wrapNormX(nx) * 360 - 180;
}

function normYToLat(ny: number) {
  const y = clamp(ny, 0.0001, 0.9999);
  return (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;
}

function localToGeo(anchorLat: number, anchorLon: number, lx: number, lz: number): { lat: number; lon: number } {
  const cosL = Math.max(0.15, Math.cos((anchorLat * Math.PI) / 180));
  const nx = lonToNormX(anchorLon) + lx / (EARTH_CIRC * cosL);
  const ny = latToNormY(anchorLat) + lz / (EARTH_CIRC * cosL);
  return { lat: normYToLat(ny), lon: normXToLon(nx) };
}

export function createWorldMap(options: MapOptions) {
  const { regions, globalRegion } = options;
  const root = $('mapModal'),
    mapHost = $('mapLibreHost'),
    canvas = $<HTMLCanvasElement>('mapCanvas');
  const ctx = canvas.getContext('2d')!;
  const input = $<HTMLInputElement>('mapSearchInput'),
    list = $('mapLandmarkList');
  const card = $('mapPlaceCard'),
    layers = $('mapLayersPopover');
  const offlineInput = document.getElementById('layerOfflineOnly') as HTMLInputElement | null;
  const checked = (id: string) => $<HTMLInputElement>(id).checked;
  const pins = document.createElement('div');
  pins.className = 'map-pins';
  canvas.after(pins);

  if (offlineInput) {
    offlineInput.checked = isOfflineOnly();
  }

  // Camera state (synced to MapLibre once lazily mounted)
  let viewLat = 52.37073;
  let viewLon = 4.88943;
  let viewZoom = 15.4;
  let frame = 0;

  // Lazy MapLibre GL instance (never created until first M press)
  let map: maplibregl.Map | null = null;
  let mapInitPromise: Promise<maplibregl.Map> | null = null;

  // Selection state for the bottom place card
  let selectedRegion: string = options.player().region;
  let selectedLandmark: RegionLandmark | undefined;
  let selectedGeo: GeoTarget | undefined;

  let selectedLink:Awaited<ReturnType<typeof resolvePlace>>|undefined;
  let activePoi:TilePlace|undefined;
  let linkEpoch=0;
  function resetLink(){
    linkEpoch++;selectedLink=undefined;activePoi=undefined;
    $('mapAssociation').hidden=true;
  }
  function linkPoi(p:TilePlace){
    const epoch=++linkEpoch;activePoi=p;selectedLink=undefined;
    const el=$('mapAssociation');el.hidden=false;el.textContent='正在核对建筑与街道…';
    void resolvePlace(p).then(result=>{
      if(epoch!==linkEpoch||root.hidden||card.hidden)return;
      selectedLink=result;
      const match={inside:'位于建筑轮廓内',nearby:'邻近建筑 · 约 '+Math.ceil(result.distanceToBuilding??0)+' 米',none:'未匹配建筑',ambiguous:'多个楼体候选，暂不归楼'};
      const reason={incomplete:'周边瓦片不完整',level:'室内或非地面楼层，未推断入口',ambiguous:'归属待核实','no-road':'附近未匹配步行道路',blocked:'未找到无阻挡的临街连接',candidate:'仅为地图推测，不是通行保证'};
      const roads:Record<string,string>={minor:'街道',service:'支路',path:'步道',pedestrian:'步行街',primary:'主干道',secondary:'次干道',tertiary:'街道',living_street:'生活街道'};
      const lines=[match[result.match]];
      if(result.roadClass)lines.push((result.frontage?'临街候选':'附近道路')+' · '+(result.roadName||roads[result.roadClass]||result.roadClass)+' · 约 '+Math.ceil(result.distanceToRoad??0)+' 米');
      if(result.accessPoint)lines.push('空心圈：候选接近点');
      lines.push(reason[result.reason]);el.textContent=lines.join('\n');schedule();
    }).catch(()=>{if(epoch===linkEpoch)el.textContent='暂时无法关联此地点';});
  }
  let poiPins:NearbyPlace[]=[];
  let pinTimer=0,pinEpoch=0,searchTimer=0,searchEpoch=0;
  const placeName=(p:TilePlace)=>p.name||p.label;
  function selectPoi(p:TilePlace){
    const name=placeName(p);
    showCardForGeo({name,lat:p.lat,lon:p.lon},false);
    applyView(p.lat,p.lon,Math.max(17.4,currentZoom()),true);
    $('mapCardSub').textContent=[p.label,p.indoor?'室内':'',p.level?'楼层 '+p.level:'',p.lat.toFixed(5)+'°, '+p.lon.toFixed(5)+'°','© OpenStreetMap contributors'].filter(Boolean).join(' · ');
    linkPoi(p);
    // Inside a curated district, browse its real scene rather than the global backdrop.
    for(const r of REGIONS){
      const k=EARTH_CIRC*Math.cos(r.origin.lat*Math.PI/180);
      const x=(p.lon-r.origin.lon)*k/360,z=(latToNormY(p.lat)-latToNormY(r.origin.lat))*k;
      const [w,h]=r.regionId==='nl-amsterdam'?[124,124]:r.regionId==='cn-hk-mongkok'?[435,325]:[1000,1050];
      if(Math.abs(x)>w||Math.abs(z)>h)continue;
      selectedRegion=r.regionId;
      selectedLandmark={id:p.key,name,subtitle:p.label,x,z,kind:'landmark'};break;
    }
  }
  function refreshPlaces(){
    const epoch=++pinEpoch;
    clearTimeout(pinTimer);poiPins=[];schedule();
    if(root.hidden||!checked('layerPoi')||currentZoom()<14)return;
    pinTimer=window.setTimeout(async()=>{
      const result=await nearbyPlaces(currentCenter(),{radius:1000,limit:5000}).catch(()=>null);
      if(!result||epoch!==pinEpoch||root.hidden)return;
      const cells=new Set<string>();
      const spacing= Math.max(52,Math.min(150,Math.round(canvas.clientWidth/9)));
      poiPins=result.places.filter(p=>p.name&&p.capabilities.length).sort((a,b)=>a.rank-b.rank||a.distance-b.distance).filter(p=>{
        const [x,y]=geoToScreen(p.lat,p.lon,canvas.clientWidth,canvas.clientHeight);
        if(x<0||y<0||x>canvas.clientWidth||y>canvas.clientHeight)return false;
        const key=Math.floor(x/spacing)+':'+Math.floor(y/58);
        if(cells.has(key))return false;cells.add(key);return true;
      }).slice(0,36);
      schedule();
    },220);
  }

  async function ensureMap(): Promise<maplibregl.Map> {
    if (map) return map;
    if (!mapInitPromise) {
      mapInitPromise = (async () => {
        const [ml, workerMod] = await Promise.all([
          import('maplibre-gl'),
          import('maplibre-gl/dist/maplibre-gl-worker.mjs?url'),
          import('maplibre-gl/dist/maplibre-gl.css'),
          ensureTileArchives(),
        ]);
        if (workerMod?.default && typeof ml.setWorkerUrl === 'function') {
          ml.setWorkerUrl(workerMod.default);
        }
        registerWorldTileProtocol(ml);

        const instance = new ml.Map({
          container: mapHost,
          style: createPastelMapStyle(isOfflineOnly()),
          center: [viewLon, viewLat],
          zoom: viewZoom,
          minZoom: MIN_ZOOM,
          maxZoom: MAX_ZOOM,
          maxPitch: 0,
          dragRotate: false,
          pitchWithRotate: false,
          attributionControl: false,
          pixelRatio: Math.min(devicePixelRatio, 1.5),
          maxTileCacheSize: 512,
          refreshExpiredTiles: false,
          cancelPendingTileRequestsWhileZooming: true,
          fadeDuration: 120,
        });

        const syncNow = () => {
          if (frame) {
            cancelAnimationFrame(frame);
            frame = 0;
          }
          draw();
        };

        instance.on('render', syncNow);
        instance.on('move', syncNow);
        instance.on('moveend',()=>{refreshPlaces();if(!list.hidden)search();});
        instance.on('zoom', syncNow);
        instance.on('resize', syncNow);
        instance.on('load', () => {
          if (root.hidden) return;
          instance.resize();
          instance.triggerRepaint();
          syncNow();
        });
        instance.on('styledata', () => {
          if (!root.hidden) instance.triggerRepaint();
        });
        instance.on('dragstart', () => {
          toggleSearch(false);
          toggleLayers(false);
        });
        instance.on('click', (e: maplibregl.MapMouseEvent) => {
          toggleSearch(false);
          toggleLayers(false);
          const lat = e.lngLat.lat;
          const lon = e.lngLat.lng;
          showCardForGeo({ name: `${lat.toFixed(3)}°, ${lon.toFixed(3)}°`, lat, lon }, false);
        });

        map = instance;
        return instance;
      })();
    }
    return mapInitPromise;
  }

  function applyView(lat: number, lon: number, z: number, animate = false) {
    viewLat = clamp(lat, -85, 85);
    viewLon = lon;
    viewZoom = clamp(z, MIN_ZOOM, MAX_ZOOM);
    if (map) {
      if (animate) map.easeTo({ center: [viewLon, viewLat], zoom: viewZoom, duration: 320 });
      else map.jumpTo({ center: [viewLon, viewLat], zoom: viewZoom });
    }
    schedule();
  }

  function currentZoom(): number {
    return map ? map.getZoom() : viewZoom;
  }

  function currentCenter(): { lat: number; lon: number } {
    if (map) {
      const c = map.getCenter();
      return { lat: c.lat, lon: c.lng };
    }
    return { lat: viewLat, lon: viewLon };
  }

  function geoToScreen(lat: number, lon: number, w: number, h: number): [number, number] {
    if (map) {
      const pt = map.project([lon, lat]);
      return [pt.x, pt.y];
    }
    const wp = 512 * Math.pow(2, viewZoom);
    let dx = lonToNormX(lon) - lonToNormX(viewLon);
    if (dx > 0.5) dx -= 1;
    if (dx < -0.5) dx += 1;
    const dy = latToNormY(lat) - latToNormY(viewLat);
    return [w / 2 + dx * wp, h / 2 + dy * wp];
  }

  function screenToGeo(sx: number, sy: number, w: number, h: number): { lat: number; lon: number } {
    if (map) {
      const ll = map.unproject([sx, sy]);
      return { lat: ll.lat, lon: ll.lng };
    }
    const wp = 512 * Math.pow(2, viewZoom);
    const nx = wrapNormX(lonToNormX(viewLon) + (sx - w / 2) / wp);
    const ny = clamp(latToNormY(viewLat) + (sy - h / 2) / wp, 0.0001, 0.9999);
    return { lat: normYToLat(ny), lon: normXToLon(nx) };
  }

  function toggleLayers(show: boolean) {
    layers.hidden = !show;
    $('btnMapLayers').setAttribute('aria-expanded', String(show));
  }

  function toggleSearch(show: boolean) {
    list.hidden = !show;
    $('btnPlaces').setAttribute('aria-expanded', String(show));
    if (show) toggleLayers(false);
  }

  function clearDetail() {
    resetLink();
    card.hidden = true;
    selectedLandmark = undefined;
    selectedGeo = undefined;
    input.value = '';
    $('btnClearSearch').hidden = true;
    schedule();
  }

  const stationMarks=stops.filter(s=>!s.city).map(stop=>({region:stop.region,mark:{id:stop.id,name:stop.name,kind:'transit' as const,x:stop.x,z:stop.z,subtitle:'公共交通站点'}}));
  const marks=(id:string)=>[...residences.filter(r=>r.region===id).map(r=>({id:'home-'+r.id,name:r.name,x:r.x,z:r.z,subtitle:'住宅 · '+r.style,kind:'landmark' as const})),...stationMarks.filter(s=>s.region===id).map(s=>s.mark),
    ...(regions[id]?.landmarks??[]).filter(m=>!stops.some(s=>s.id===m.id))];
  let action:(()=>void)|undefined;
  function routeCard(goal:GeoTarget,returnOnly=false){
    $('btnMapHouse').hidden=true;
    const player=options.player(),from=nearestStop(player,player.region),dest=nearestStop(goal);
    const detail=$('transitDetail'),button=$('btnMapTravel');
    button.hidden=false;action=undefined;
    if(returnOnly){detail.textContent='';button.textContent='返回角色';action=options.returnToPlayer;return;}
    if(!dest||dest.distance>transitCoverage||!from){
      button.hidden=true;detail.textContent=!from?'当前位置暂无交通站点，可浏览地图':'附近没有已开放的交通站点，仅支持浏览';return;
    }
    const to=dest.stop,at=from.distance<=boardingRadius;
    if(from.distance>transitCoverage&&from.stop.city){button.hidden=true;detail.textContent='当前位置不在已开放的站点服务范围内';return;}
    const last=dest.distance>5?' · 下车后约 '+Math.ceil(dest.distance)+' 米':'';
    const same=from.stop.id===to.id;
    detail.textContent=(same?'最近站点 · '+to.name:transitLine(from.stop,to)+' · '+from.stop.name+' → '+to.name)+last;
    if(!at){
      button.textContent='指引到站 · '+Math.ceil(from.distance)+' 米';
      action=()=>options.guide(from.stop,to,goal);
    }else if(same){button.textContent='已在本站 · 返回角色';action=options.returnToPlayer;}
    else{button.textContent='乘车至'+to.name;action=()=>options.travel(to,goal);}
  }

  function showCardForRegion(regionId: string, place?: RegionLandmark, focus = true) {
    resetLink();
    selectedRegion = regionId;
    selectedLandmark = place;
    selectedGeo = undefined;
    toggleSearch(false);
    toggleLayers(false);
    input.blur();
    const info = getRegionById(regionId);
    $('mapCardTitle').textContent = place ? place.name : regionName(regionId);
    $('mapCardSub').textContent = place
      ? place.subtitle
      : regionId === 'nl-amsterdam'
        ? `${info.countryName}，${info.districtName}`
        : info.cityName;
    const goal=place?localToGeo(info.origin.lat,info.origin.lon,place.x,place.z):info.origin;
    routeCard({...goal,name:place?.name??regionName(regionId)},!place&&options.player().region===regionId);
    const unit=residences.find(r=>'home-'+r.id===place?.id);
    if(unit){
      $('btnMapHouse').hidden=false;
      $('btnMapHouse').onclick=()=>{close();options.chooseHome(unit.id);};
    }
    card.hidden = false;
    if (focus) {
      const target = place
        ? localToGeo(info.origin.lat, info.origin.lon, place.x, place.z)
        : { lat: info.origin.lat, lon: info.origin.lon };
      const targetZoom = Math.max(
        currentZoom(),
        regionId === 'nl-amsterdam' ? 15.5 : regionId === 'cn-hk-mongkok' ? 14.6 : 14.2
      );
      applyView(target.lat, target.lon, targetZoom, true);
    }
    void options.loadRevisions(regionId).then(schedule);
    schedule();
  }

  function showCardForGeo(geo: GeoTarget, focus = false) {
    resetLink();
    selectedRegion = globalId;
    selectedLandmark = undefined;
    selectedGeo = geo;
    toggleSearch(false);
    toggleLayers(false);
    input.blur();
    $('mapCardTitle').textContent = geo.name;
    $('mapCardSub').textContent = `${geo.lat.toFixed(4)}°, ${geo.lon.toFixed(4)}° · 全球街区`;
    routeCard(geo);
    card.hidden = false;
    if (focus) {
      applyView(geo.lat, geo.lon, Math.max(currentZoom(), 14.2), true);
    }
    schedule();
  }

  function draw() {
    frame = 0;
    if (root.hidden) return;
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(devicePixelRatio, 1.5);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const z = currentZoom();

    // 1. Optional subtle co-build revision badges (no opaque local surface cutout over the global map)
    if (z >= 13.5 && checked('layerPR')) {
      for (const r of REGIONS) {
        const revs = options.revisions(r.regionId);
        if (!revs || !revs.length) continue;
        const [ax, ay] = geoToScreen(r.origin.lat, r.origin.lon, w, h);
        if (ax < -w || ax > w * 2 || ay < -h || ay > h * 2) continue;
        const eastGeo = localToGeo(r.origin.lat, r.origin.lon, 100, 0);
        const [ex] = geoToScreen(eastGeo.lat, eastGeo.lon, w, h);
        const pxPerMeter = Math.abs(ex - ax) / 100;
        if (!Number.isFinite(pxPerMeter) || pxPerMeter <= 0) continue;
        for (const rev of revs) {
          const rx = Number(rev?.x ?? rev?.position?.x);
          const rz = Number(rev?.z ?? rev?.position?.z);
          if (!Number.isFinite(rx) || !Number.isFinite(rz)) continue;
          const sx = ax + rx * pxPerMeter;
          const sy = ay + rz * pxPerMeter;
          if (sx < -20 || sx > w + 20 || sy < -20 || sy > h + 20) continue;
          ctx.beginPath();
          ctx.arc(sx, sy, 5, 0, Math.PI * 2);
          ctx.fillStyle = '#ffffff';
          ctx.fill();
          ctx.lineWidth = 2;
          ctx.strokeStyle = '#393a40';
          ctx.stroke();
        }
      }
    }

    // 2. Draw player dot & remote players at their true geographic coordinates
    const player = options.player();
    function dot(sx: number, sy: number, radius: number, fill: string) {
      ctx.beginPath();
      ctx.arc(sx, sy, radius, 0, 2 * Math.PI);
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (player.region !== globalId) {
      const pInfo = getRegionById(player.region);
      for (const other of options.others()) {
        const og = localToGeo(pInfo.origin.lat, pInfo.origin.lon, other.x, other.z);
        const [ox, oy] = geoToScreen(og.lat, og.lon, w, h);
        if (ox > -20 && ox < w + 20 && oy > -20 && oy < h + 20) {
          dot(ox, oy, 6, '#fff');
          dot(ox, oy, 4, '#ae6a36');
        }
      }
    }
    const [px, py] = geoToScreen(player.lat, player.lon, w, h);
    if (px > -30 && px < w + 30 && py > -30 && py < h + 30) {
      dot(px, py, 18, '#393a402b');
      dot(px, py, 9.5, '#fff');
      dot(px, py, 6.5, '#393a40');
    }

    if(selectedLink&&!card.hidden&&z>=15){
      const link=selectedLink;
      ctx.save();ctx.lineWidth=2;ctx.strokeStyle='#383942';ctx.fillStyle='rgba(44,46,54,.13)';
      if(link.outline.length){
        ctx.beginPath();
        for(const ring of link.outline){
          ring.forEach((pt,i)=>{
            const [x,y]=geoToScreen(pt.lat,pt.lon,w,h);
            if(i===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);
          });
          ctx.closePath();
        }
        ctx.fill('evenodd');ctx.stroke();
      }
      if(link.accessPoint&&link.roadPoint){
        const start=link.frontage??link;
        ctx.beginPath();ctx.moveTo(...geoToScreen(start.lat,start.lon,w,h));
        ctx.lineTo(...geoToScreen(link.roadPoint.lat,link.roadPoint.lon,w,h));ctx.setLineDash([5,3]);ctx.stroke();
      }
      ctx.restore();
    }
    // 3. Draw clicked custom pin if any
    if (selectedGeo) {
      const [gx, gy] = geoToScreen(selectedGeo.lat, selectedGeo.lon, w, h);
      if (gx > -30 && gx < w + 30 && gy > -30 && gy < h + 30) {
        dot(gx, gy, 15, 'rgba(37, 99, 235, 0.22)');
        dot(gx, gy, 8, '#fff');
        dot(gx, gy, 5.5, '#2563eb');
      }
    }

    if(selectedLink?.accessPoint&&!card.hidden&&z>=15){
      const p=selectedLink.accessPoint,[ax,ay]=geoToScreen(p.lat,p.lon,w,h);
      ctx.save();ctx.beginPath();ctx.arc(ax,ay,7,0,2*Math.PI);ctx.lineWidth=4;ctx.strokeStyle='white';ctx.stroke();
      ctx.lineWidth=2;ctx.strokeStyle='#30343a';ctx.stroke();ctx.restore();
    }
    // 4. DOM pins: region markers when zoomed out; curated landmarks when zoomed in
    const occupied: [number, number][] = [];
    const visible = new Set<string>();

    const upsertPin = (
      key: string,
      label: string,
      kind: string,
      sx: number,
      sy: number,
      isSelected: boolean,
      onClick: () => void
    ) => {
      if (sx < -20 || sx > w + 20 || sy < -20 || sy > h + 20) return;
      const close = Math.hypot(sx - px, sy - py) < 24;
      const crowded = occupied.some(([a, b]) => Math.abs(a - sx) < 105 && Math.abs(b - sy) < 27);
      let pin = pins.querySelector<HTMLButtonElement>(`[data-pin="${CSS.escape(key)}"]`);
      if (!pin) {
        pin = document.createElement('button');
        pin.dataset.pin = key;
        pins.append(pin);
      }
      pin.title = label;
      pin.textContent = label;
      pin.onclick = onClick;
      pin.className = `map-pin ${kind}${isSelected ? ' selected' : ''}${close ? ' near' : ''}${crowded && !isSelected ? ' compact' : ''}`;
      if (sx > w - 142 && !close) pin.classList.add('flip');
      pin.style.setProperty('--pin-x', `${sx.toFixed(2)}px`);
      pin.style.setProperty('--pin-y', `${sy.toFixed(2)}px`);
      if (!crowded) occupied.push([sx, sy]);
      visible.add(key);
    };

    if(z>=13.2&&checked('layerTransit'))for(const s of stops){
      if(!s.city)continue;
      const [x,y]=geoToScreen(s.lat,s.lon,w,h);
      upsertPin('stop:'+s.id,s.name,'transit',x,y,selectedGeo?.name===s.name,()=>showCardForGeo(s,true));
    }
    if (z < 13.2) {
      for (const r of REGIONS) {
        const [rx, ry] = geoToScreen(r.origin.lat, r.origin.lon, w, h);
        upsertPin(
          `region:${r.regionId}`,
          regionName(r.regionId),
          'landmark',
          rx,
          ry,
          !selectedGeo && !selectedLandmark && selectedRegion === r.regionId && !card.hidden,
          () => showCardForRegion(r.regionId, undefined, true)
        );
      }
    } else {
      for (const r of REGIONS) {
        const reg = regions[r.regionId];
        if (!reg) continue;
        for (const mark of marks(r.regionId)) {
          const transit = mark.kind === 'transit';
          if (!checked(transit ? 'layerTransit' : 'layerPlaces') && selectedLandmark !== mark) continue;
          const mg = localToGeo(r.origin.lat, r.origin.lon, mark.x, mark.z);
          const [mx, my] = geoToScreen(mg.lat, mg.lon, w, h);
          upsertPin(
            `mark:${r.regionId}:${mark.id}`,
            mark.name,
            mark.kind,
            mx,
            my,
            selectedLandmark === mark,
            () => showCardForRegion(r.regionId, mark, true)
          );
        }
      }
    }

    if(z>=14&&checked('layerPoi'))for(const p of poiPins){
      const [x,y]=geoToScreen(p.lat,p.lon,w,h);
      if(occupied.some(([a,b])=>Math.abs(a-x)<122&&Math.abs(b-y)<34))continue;
      upsertPin('poi:'+p.key,p.name,'poi',x,y,selectedLandmark?.id===p.key,()=>selectPoi(p));
    }
    for (const child of Array.from(pins.children)) {
      if (!visible.has((child as HTMLElement).dataset.pin!)) child.remove();
    }

    // 5. Dynamic true-meter / km scale bar at current latitude
    const center = currentCenter();
    const cosL = Math.max(0.15, Math.cos((center.lat * Math.PI) / 180));
    const pxPerMeter = (512 * Math.pow(2, z)) / (EARTH_CIRC * cosL);
    const candidates = [5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000, 200000, 500000, 1000000, 2000000];
    const metres = candidates.filter((m) => m * pxPerMeter < 115).pop() ?? 5;
    $('mapScale').style.width = `${Math.max(24, metres * pxPerMeter)}px`;
    $('mapScale').textContent = metres >= 1000 ? `${metres / 1000} 公里` : `${metres} 米`;
    $<HTMLButtonElement>('btnZoomIn').disabled = z >= MAX_ZOOM - 0.05;
    $<HTMLButtonElement>('btnZoomOut').disabled = z <= MIN_ZOOM + 0.05;
    $('mapCredit').textContent = getTileSourceAttribution();
  }

  function schedule() {
    if (!frame && !root.hidden) frame = requestAnimationFrame(draw);
  }

  function zoomBy(deltaZ: number) {
    if (map) {
      map.easeTo({ zoom: clamp(map.getZoom() + deltaZ, MIN_ZOOM, MAX_ZOOM), duration: 200 });
    } else {
      viewZoom = clamp(viewZoom + deltaZ, MIN_ZOOM, MAX_ZOOM);
      schedule();
    }
  }

  $('btnZoomIn').onclick = () => zoomBy(0.9);
  $('btnZoomOut').onclick = () => zoomBy(-0.9);
  window.addEventListener('resize', () => {
    if (!root.hidden && map) map.resize();
    schedule();
  });
  for (const id of ['layerPR', 'layerTransit', 'layerPlaces']) $(id).onchange = schedule;
  $('layerPoi').onchange=refreshPlaces;
  if (offlineInput) {
    offlineInput.onchange = () => {
      const next = offlineInput.checked;
      setOfflineOnly(next);
      if(activePoi)clearDetail();
      refreshPlaces();if(!list.hidden)search();
      if (map) {
        map.setStyle(createPastelMapStyle(next));
      }
      options.notify(next ? '已切换为仅本地离线瓦片' : '已开启本地优先 + OpenFreeMap 回退');
      schedule();
    };
  }
  $('btnMapLayers').onclick = () => {
    toggleSearch(false);
    toggleLayers(layers.hidden);
  };
  const creditWrap = $('mapCreditWrap');
  const creditBtn = $('btnMapCredit');
  creditBtn.onclick = (e) => {
    e.stopPropagation();
    const open = creditWrap.classList.toggle('open');
    creditBtn.setAttribute('aria-expanded', String(open));
  };

  function focusOnTarget(id: string, showDetails = false) {
    clearDetail();
    if (id === globalId) {
      applyView(globalRegion.currentLat, globalRegion.currentLon, 14.2, false);
      if (showDetails) {
        showCardForGeo({ name: globalRegion.currentName || '全球漫游', lat: globalRegion.currentLat, lon: globalRegion.currentLon }, false);
      }
    } else {
      const p = options.player();
      const info = getRegionById(id);
      const lat = p.region === id ? p.lat : info.origin.lat;
      const lon = p.region === id ? p.lon : info.origin.lon;
      const z = id === 'nl-amsterdam' ? 15.4 : id === 'cn-hk-mongkok' ? 14.4 : 13.9;
      applyView(lat, lon, z, false);
      selectedRegion = id;
      if (showDetails) showCardForRegion(id, undefined, false);
      void options.loadRevisions(id).then(schedule);
    }
    schedule();
  }

  function search() {
    const query = input.value.trim().toLowerCase();
    $('btnClearSearch').hidden = !query;
    list.replaceChildren();
    toggleSearch(true);
    function add(name: string, context: string, click: () => void, keywords = '') {
      if (query && !`${name} ${context} ${keywords}`.toLowerCase().includes(query)) return;
      const row = document.createElement('button'),
        label = document.createElement('span'),
        extra = document.createElement('small');
      label.textContent = name;
      extra.textContent = context;
      row.append(label, extra);
      row.onclick = click;
      list.append(row);
    }
    for (const r of REGIONS) {
      const name = regionName(r.regionId);
      add(name, `${name === r.cityName ? r.countryName : r.cityName} · 精修区`, () => showCardForRegion(r.regionId, undefined, true), r.districtName);
    }
    for (const r of REGIONS) {
      for (const mark of marks(r.regionId)) {
        const kind = mark.kind === 'transit' ? '交通' : mark.kind === 'plaza' ? '街区' : '地标';
        add(mark.name, `${regionName(r.regionId)} · ${kind}`, () => showCardForRegion(r.regionId, mark, true), mark.subtitle);
      }
    }
    for (const city of GLOBAL_PRESETS) {
      add(city.name, `${city.country} · 全球白模`, () => showCardForGeo(city, true));
    }
    for(const s of stops)if(s.city)add(s.name,s.city+' · 公共交通',()=>showCardForGeo(s,true));
    const coords = query.match(/^(-?\d+(?:\.\d+)?)\s*[,，\s]\s*(-?\d+(?:\.\d+)?)$/);
    if (coords && Math.abs(+coords[1]) <= 85.05 && Math.abs(+coords[2]) <= 180) {
      const lat = +coords[1],
        lon = +coords[2];
      add(query, '纬度，经度', () => showCardForGeo({ name: `${lat.toFixed(3)}°, ${lon.toFixed(3)}°`, lat, lon }, true));
    }
    const epoch=++searchEpoch;
    clearTimeout(searchTimer);
    if(query&&!coords){
      const note=document.createElement('small');note.className='poi-note';note.textContent='正在查找地图中心附近的地点…';list.append(note);
      searchTimer=window.setTimeout(async()=>{
        const center=currentCenter();
        const result=await nearbyPlaces(center,{radius:1000,query,limit:24}).catch(()=>null);
        if(epoch!==searchEpoch||root.hidden||list.hidden||!note.isConnected)return;
        if(!result?.loaded){note.textContent='此处暂无可用的街区瓦片';return;}
        note.textContent='地图中心 '+Math.round(result.radius)+' 米内 · '+(result.places.length?'按距离排序':'未找到匹配地点')+(result.loaded<result.total?' · 部分覆盖':'');
        for(const p of result.places){
          const row=document.createElement('button'),label=document.createElement('span'),extra=document.createElement('small');
          label.textContent=placeName(p);extra.textContent=p.label+' · '+Math.round(p.distance)+' m';
          row.append(label,extra);row.onclick=()=>selectPoi(p);list.append(row);
        }
        if(list.dataset.submit===String(epoch))list.querySelector('button')?.click();
      },200);
    }
    if (!list.childElementCount) list.textContent = '未找到地点，试试城市名或纬度、经度';
    list.scrollTop = 0;
  }

  input.onfocus = search;
  input.onclick = () => {
    if (list.hidden) search();
  };
  input.oninput = () => {
    resetLink();
    card.hidden = true;
    selectedLandmark = undefined;
    selectedGeo = undefined;
    schedule();
    search();
  };
  $('btnPlaces').onclick = () => {
    if (list.hidden) {
      input.focus();
      if (list.hidden) search();
    } else toggleSearch(false);
  };
  $('btnClearSearch').onclick = () => {
    clearDetail();
    input.focus();
    search();
  };
  $('btnClosePlace').onclick = () => {
    toggleSearch(false);
    clearDetail();
  };
  $('mapSearch').onsubmit = (e) => {
    e.preventDefault();
    search();
    if (input.value.trim()) {
      const first=list.querySelector('button');
      if(first)first.click();
      else if(list.querySelector('.poi-note'))list.dataset.submit=String(searchEpoch);
    }
  };
  $('btnMapCenterChar').onclick = () => {
    const p = options.player();
    applyView(p.lat, p.lon, p.region === 'nl-amsterdam' ? 15.4 : 14.4, true);
    clearDetail();
  };

  function close() {
    input.blur();
    resetLink();
    root.hidden = true;
    ++pinEpoch;++searchEpoch;clearTimeout(pinTimer);clearTimeout(searchTimer);
    options.close();
  }
  $('btnMapClose').onclick = close;
  $('btnMapBrowse3D').onclick = $('btnMap3D').onclick = () => {
    const geo =
      selectedGeo ??
      (selectedRegion === globalId
        ? { name: '全球漫游', ...screenToGeo(canvas.clientWidth / 2, canvas.clientHeight / 2, canvas.clientWidth, canvas.clientHeight) }
        : undefined);
    const targetId = selectedLandmark ? selectedRegion : geo ? globalId : selectedRegion;
    const mark = selectedLandmark;
    close();
    options.browse(targetId, mark, mark ? undefined : geo);
  };
  $('btnMapTravel').onclick = () => {
    const run=action;if(!run)return;
    close();run();
  };

  return {
    open(id: string, showDetails = false) {
      root.hidden = false;
      pins.replaceChildren();
      focusOnTarget(id, showDetails);
      void ensureMap().then((instance) => {
        if (root.hidden) return;
        const syncOpen = () => {
          if (root.hidden) return;
          instance.resize();
          instance.jumpTo({ center: [viewLon, viewLat], zoom: viewZoom });
          instance.triggerRepaint();
          draw();
        };
        syncOpen();refreshPlaces();
        requestAnimationFrame(() => {
          syncOpen();
          // Second frame ensures WebGL canvas & tile queue wake up immediately after un-hiding
          requestAnimationFrame(() => {
            if (root.hidden) return;
            instance.resize();
            instance.triggerRepaint();
            draw();
          });
        });
      });
    },
    selectPoi,
    selectCoordinates(lat:number,lon:number){showCardForGeo({name:'浏览位置',lat,lon});},
    selectStop(id:string,goal?:{lat:number;lon:number}){
      const global=stops.find(s=>s.city&&s.id===id);
      if(global){showCardForGeo(global,true);if(goal)routeCard({...goal,name:global.name});return;}
      const target=stationMarks.find(v=>v.mark.id===id);
      if(target){
        showCardForRegion(target.region,target.mark,true);
        if(goal)routeCard({...goal,name:target.mark.name});
      }
    },
    setView(lat: number, lon: number, z: number) {
      applyView(lat, lon, z, false);
    },
    close,
    escape() {
      if (!layers.hidden) toggleLayers(false);
      else if (!list.hidden) {
        toggleSearch(false);
        input.blur();
      } else if (!card.hidden) clearDetail();
      else close();
    },
  };
}
