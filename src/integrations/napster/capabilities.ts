// Documentation-derived capabilities, not evidence of a live connection.
export const napsterCapabilities={
 sdkPackage:"@touchcastllc/napster-companion-api",
 authentication:"server-api-key / session-scoped token",
 nativeSearch:"documented; citations and latency unverified",
 crossSessionMemory:"omit externalClientId; verify isolation before release",
 termination:"DELETE connection then inspect authenticated session and cost",
 absoluteLifetime:"unverified",
 maxDocumentedWebrtcConcurrency:5,
 documentedConnectionRequestsPerSecond:1,
 publicLiveReady:false,
} as const;
