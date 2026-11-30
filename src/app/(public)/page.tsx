import {loadPublishedBossCatalog} from "@/modules/bosses/catalog.server";
import {HomeHero} from "@/modules/bosses/components/home-hero";
export const dynamic="force-dynamic";
export default async function Home(){const {bosses}=await loadPublishedBossCatalog();return <HomeHero bosses={bosses}/>;}
