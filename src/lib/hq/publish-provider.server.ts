import { validProviderId, type PublishOptions } from "../../../hq/src/marketing-publish.ts";
import type { Channel } from "../../../hq/src/campaign-intelligence";
type Result={state:"submitted"|"processing";providerId:string};
type Input={channel:Channel;accountId:string;token:string;title:string;caption:string;options:PublishOptions;graph:string;video?:Blob;url?:string;container?:string};
const object=(v:unknown):Record<string,unknown>=>v&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
function id(value:unknown){if(!validProviderId(value))throw new Error("Provider response missing ID");return value;}
function uploadUrl(value:unknown,hosts:string[],prefix:string){
 if(typeof value!=="string")throw new Error("Missing upload URL");
 const url=new URL(value);
 if(url.protocol!=="https:"||!hosts.includes(url.hostname)||url.username||url.password||url.port||!url.pathname.startsWith(prefix))throw new Error("Unexpected upload URL");
 return url.toString();
}
// No retry, no redirects, no token in query strings, no raw provider responses returned.
export async function publishProvider(i:Input,fetcher:typeof fetch=fetch):Promise<Result>{
 const request=async(url:string,method:string,headers:Record<string,string>,body?:BodyInit)=>{
  const r=await fetcher(url,{method,headers,body,redirect:"error",cache:"no-store",signal:AbortSignal.timeout(25000)});
  if(!r.ok)throw new Error("Provider request not confirmed");return r;
 };
 const json=async(r:Response)=>object(await r.json());
 const auth={Authorization:"Bearer "+i.token};
 const graph=(path:string,fields:Record<string,string>)=>request(i.graph+"/"+path,"POST",{...auth,"Content-Type":"application/x-www-form-urlencoded"},new URLSearchParams(fields));
 if(i.channel==="youtube_shorts"){
  if(!i.video||i.video.type!=="video/mp4"||i.video.size>32*1024*1024)throw new Error("Invalid upload object");
  const init=await request("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status&notifySubscribers=false","POST",{...auth,"Content-Type":"application/json","X-Upload-Content-Type":"video/mp4","X-Upload-Content-Length":String(i.video.size)},JSON.stringify({snippet:{title:i.title,description:i.caption,categoryId:"22"},status:{privacyStatus:i.options.visibility,selfDeclaredMadeForKids:i.options.madeForKids,containsSyntheticMedia:i.options.synthetic}}));
  const url=uploadUrl(init.headers.get("Location"),["www.googleapis.com","youtube.googleapis.com"],"/upload/youtube/v3/videos");
  const result=await json(await request(url,"PUT",{...auth,"Content-Type":"video/mp4"},i.video));
  if(object(result.snippet).channelId!==i.accountId)throw new Error("Upload destination not confirmed");
  return {state:"submitted",providerId:id(result.id)};
 }
 if(!/^\d+$/.test(i.accountId))throw new Error("Invalid Meta identity");
 if(i.channel==="instagram_reels"){
  if(!i.container){
   if(!i.url)throw new Error("Missing render URL");
   const created=await json(await graph(i.accountId+"/media",{media_type:"REELS",video_url:i.url,caption:[i.title,i.caption].join("\n\n"),share_to_feed:String(i.options.shareToFeed)}));
   return {state:"processing",providerId:id(created.id)};
  }
  const container=id(i.container);
  const status=await json(await request(i.graph+"/"+container+"?fields=status_code","GET",auth));
  if(status.status_code==="IN_PROGRESS")return {state:"processing",providerId:container};
  if(status.status_code!=="FINISHED")throw new Error("Container is not publishable");
  const posted=await json(await graph(i.accountId+"/media_publish",{creation_id:container}));
  return {state:"submitted",providerId:id(posted.id)};
 }
 if(!i.url)throw new Error("Missing render URL");
 const start=await json(await graph(i.accountId+"/video_reels",{upload_phase:"start"}));
 const videoId=id(start.video_id);
 const url=uploadUrl(start.upload_url,["rupload.facebook.com"],"/");
 const uploaded=await json(await request(url,"POST",{Authorization:"OAuth "+i.token,file_url:i.url}));
 if(uploaded.success!==true)throw new Error("Upload not confirmed");
 const finish=await json(await graph(i.accountId+"/video_reels",{upload_phase:"finish",video_id:videoId,video_state:"PUBLISHED",title:i.title,description:i.caption}));
 if(finish.success!==true)throw new Error("Publish not confirmed");
 return {state:"submitted",providerId:videoId};
}
