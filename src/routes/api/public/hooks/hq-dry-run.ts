import { createFileRoute } from "@tanstack/react-router";
import { authorizeWorker, workerConfiguration } from "@/lib/hq/dry-run-worker-config.server";
export const Route=createFileRoute("/api/public/hooks/hq-dry-run")({
  server:{handlers:{
    POST:async({request})=>{
      const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{"Cache-Control":"no-store"}});
      if(!authorizeWorker(request.headers.get("x-hq-dry-run-secret")))return json({ok:false,error:"Unauthorized"},401);
      const config=workerConfiguration();
      if(!config.enabled)return json({ok:true,mode:"dry-run",paused:true});
      try{
        const {supabaseAdmin}=await import("@/integrations/supabase/client.server");
        const {runDryRunWorker}=await import("@/lib/hq/dry-run-worker.server");
        return json({ok:true,...await runDryRunWorker(supabaseAdmin,config.owner)});
      }catch{return json({ok:false,error:"Dry-run worker unavailable"},503);}
    },
  }},
});
