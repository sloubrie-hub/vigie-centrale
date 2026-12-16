import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingIncludes: { "/api/emploi": ["./lib/data/rome-skills.json.gz"] },
};

export default nextConfig;
