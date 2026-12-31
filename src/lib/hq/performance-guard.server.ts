import { readMeasurement } from "../../../hq/src/marketing-operation.ts";
import { readPublication } from "../../../hq/src/marketing-publish.ts";
import { readPerformance } from "../../../hq/src/marketing-performance.ts";
const obj=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function performanceRevisionGuard(query:any,metadata:unknown,allowInFlight=false){
  const measurement=readMeasurement(obj(metadata).hq_campaign_measurement);
  query=measurement?query.eq("output_metadata->hq_campaign_measurement->>revision",String(measurement.revision)):query.is("output_metadata->hq_campaign_measurement",null);
  const publication=readPublication(obj(metadata).hq_publication);
  if(!allowInFlight&&publication?.entries.some(e=>e.state==="in_flight"))throw new Error("Publication is in flight; reconcile first");
  query=publication?query.eq("output_metadata->hq_publication->>revision",String(publication.revision)):query.is("output_metadata->hq_publication",null);
  const current=readPerformance(obj(metadata).hq_performance);
  return current?query.eq("output_metadata->hq_performance->>revision",String(current.revision)):query.is("output_metadata->hq_performance",null);
}
