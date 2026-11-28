// A report or user-facing score must refer to the latest finalized revision,
// never an arbitrary database row or an unfinished attempt.
export function currentAssessment<T extends {phase:string;revisionNo:number;finalizedAt:Date|null}>(rows:readonly T[],phase:"initial"|"final"):T|undefined{
 return rows.reduce<T|undefined>((best,row)=>row.phase===phase&&row.finalizedAt&&(!best||row.revisionNo>best.revisionNo)?row:best,undefined);
}
