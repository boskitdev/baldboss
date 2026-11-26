import type { NextConfig } from "next";
const config: NextConfig = {poweredByHeader:false,serverExternalPackages:["@react-pdf/renderer"],async headers(){return [{source:"/share/:path*",headers:[{key:"Cache-Control",value:"private, no-store"},{key:"X-Robots-Tag",value:"noindex, nofollow"},{key:"Referrer-Policy",value:"no-referrer"}]}];}};
export default config;
