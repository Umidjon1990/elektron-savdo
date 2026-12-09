import {Plus,X} from 'lucide-react';

export const MAX_CARTS=4;
// Tabs for several simultaneous customers ("Mijoz 1", "Mijoz 2", ...). Each tab
// is an independent cart; paying one never touches the others.
export function CartTabs({counts,active,onSelect,onAdd,onClose}:{counts:number[];active:number;onSelect:(i:number)=>void;onAdd:()=>void;onClose:(i:number)=>void}){
  return <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-b bg-slate-50 px-2 py-1.5" role="tablist" aria-label="Mijozlar savatlari" data-testid="cart-tabs">
    {counts.map((n,i)=><div key={i} className={`flex items-center rounded-lg text-xs font-semibold transition ${active===i?'bg-primary text-primary-foreground shadow-sm':'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100'}`}>
      <button role="tab" aria-selected={active===i} onClick={()=>onSelect(i)} className="whitespace-nowrap px-3 py-1.5" data-testid={`cart-tab-${i}`}>Mijoz {i+1}{n>0&&<span className={`ml-1.5 rounded-full px-1.5 py-0.5 text-[10px] ${active===i?'bg-white/25':'bg-primary/10 text-primary'}`}>{n}</span>}</button>
      {counts.length>1&&<button aria-label={`Mijoz ${i+1} savatini yopish`} onClick={()=>onClose(i)} className="px-1.5 py-1.5 opacity-70 hover:opacity-100"><X className="h-3.5 w-3.5"/></button>}
    </div>)}
    {counts.length<MAX_CARTS&&<button onClick={onAdd} aria-label="Yangi mijoz savatini ochish" className="flex items-center gap-1 whitespace-nowrap rounded-lg bg-white px-2.5 py-1.5 text-xs font-semibold text-primary ring-1 ring-primary/30 hover:bg-primary/5" data-testid="cart-add"><Plus className="h-3.5 w-3.5"/>Mijoz</button>}
  </div>;
}
