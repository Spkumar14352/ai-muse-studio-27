import { readPerformance } from "../../../hq/src/marketing-performance.ts";
const obj=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function performanceRevisionGuard(query:any,metadata:unknown){
  const current=readPerformance(obj(metadata).hq_performance);
  return current?query.eq("output_metadata->hq_performance->>revision",String(current.revision)):query.is("output_metadata->hq_performance",null);
}
