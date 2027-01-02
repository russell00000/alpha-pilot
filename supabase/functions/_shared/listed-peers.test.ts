import { expect, test } from "bun:test";
import { peerSymbols, listedPeers } from "./listed-peers.ts";
test("share class aliases cannot double count a peer or the subject",()=>{
  expect(peerSymbols("BRK.B",[["BRK-B","abc.a","Z"],["ABC-A","z","D","BAD?"]])).toEqual([["ABC-A","Z"],["D"]]);
});
test("only active listed stocks can supply multiples",()=>{
  const rows=["etf","right","unit","warrant","partnership_unit","stock"].map((asset_type,i)=>({symbol:"T"+i,asset_type,is_active:true}));
  rows.push({symbol:"OLD",asset_type:"stock",is_active:false},{symbol:"BRK.B",asset_type:"stock",is_active:true});
  expect(listedPeers([["T0","T1","T2","T3","T4","T5"],["OLD","UNKNOWN","BRK-B"]],rows)).toEqual([["T5"],["BRK-B"]]);
});
