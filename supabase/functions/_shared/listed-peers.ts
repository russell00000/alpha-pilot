// The listing master uses BRK.B and quote providers may use BRK-B.
export const canonical = (s:string) => s.toUpperCase().replace(/\./g,"-");
export function peerSymbols(target:string, groups: string[][]) {
  const seen=new Set([canonical(target)]);
  return groups.map(group=>group.map(canonical).filter(symbol=>{
    if (!/^[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(symbol) || seen.has(symbol)) return false;
    seen.add(symbol);
    return true;
  }));
}
export function listedPeers(groups:string[][], rows:{symbol:string;asset_type:string;is_active:boolean}[]) {
  const stocks=new Set(rows.filter(r=>r.is_active && r.asset_type==="stock").map(r=>canonical(r.symbol)));
  return groups.map(group=>group.filter(s=>stocks.has(s)));
}
