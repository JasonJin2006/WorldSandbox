export interface NearbyAction {
  id:string;
  region:string;
  x:number;
  z:number;
  radius:number;
  label:string;
  enabled?:()=>boolean;
  run:()=>void;
}

/** Prompts and input resolve against the same player-relative query, never camera position. */
export class Interactions {
  private actions=new Map<string,NearbyAction>();
  private previous='';
  private hint=document.getElementById('interactionHint')!;
  constructor(private context:()=>{region:string;x:number;z:number}|null){}
  register(action:NearbyAction){
    if(this.actions.has(action.id))throw Error(`Duplicate interaction: ${action.id}`);
    this.actions.set(action.id,action);
    return ()=>this.actions.delete(action.id);
  }
  private nearest(){
    const p=this.context();
    if(!p)return;
    let best:NearbyAction|undefined,range=Infinity;
    for(const a of this.actions.values()){
      if(a.region!==p.region||a.enabled?.()===false)continue;
      const d=Math.hypot(a.x-p.x,a.z-p.z);
      if(d<=a.radius&&d<range){best=a;range=d;}
    }
    return best;
  }
  use(){
    const a=this.nearest();
    if(!a)return false;
    a.run();return true;
  }
  update(extra='',status=''){
    const action=this.nearest();
    this.hint.hidden=!action;
    if(!action)return;
    const text=action.label+extra+status;
    if(this.previous===text)return;
    this.previous=text;
    const key=document.createElement('kbd');key.textContent='G';
    this.hint.replaceChildren(key,action.label);
    if(extra)this.hint.append('　'+extra);
    if(status)this.hint.append('　'+status);
  }
}
