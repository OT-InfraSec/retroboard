/** @type {import('next').NextConfig} */
export default {
  transpilePackages: ["@retroboard/domain", "@retroboard/protocol", "@retroboard/okr-domain"],
  poweredByHeader: false,
};
