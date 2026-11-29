import {loadPublishedBossCatalog} from "@/modules/bosses/catalog.server";
import {Boardroom} from "@/modules/bosses/components/boardroom";
export const dynamic="force-dynamic";
export default async function BoardroomPage(){const {bosses}=await loadPublishedBossCatalog();return <Boardroom bosses={bosses}/>;}
