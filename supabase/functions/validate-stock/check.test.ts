import { expect, test } from "bun:test";
import { MODEL_VERSION, TARGET_REVISION } from "../_shared/valuation/config.ts";
import { validationStatus } from "./check.ts";
test("only the requested security and current target revision qualify", () => {
  const v = {listed_peers_version:1,ticker:"BRK-B",engine_version:MODEL_VERSION,target_revision:TARGET_REVISION,
    review:{required:false},peer_target_12m:500};
  expect(validationStatus("BRK.B",{...v,listed_peers_version:undefined})).toBe("wrong_version");
  expect(validationStatus("BRK.B",v)).toBe("evaluated");
  expect(validationStatus("BRK.B",{...v,target_revision:"old"})).toBe("wrong_version");
  expect(validationStatus("BRK.A",v)).toBe("provider_error");
  expect(validationStatus("BRK.B",{...v,review:{required:true}})).toBe("held");
  expect(validationStatus("BRK.B",{...v,peer_target_12m:null})).toBe("no_peer_target");
  for (const value of [NaN,0,-1,Infinity,undefined]) {
    expect(validationStatus("BRK.B",{...v,peer_target_12m:value})).toBe("provider_error");
  }
});
