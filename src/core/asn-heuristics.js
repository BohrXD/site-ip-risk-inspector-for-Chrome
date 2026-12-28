const DATACENTER_ASNS = new Set([
  13335, // Cloudflare
  209242, // Cloudflare WARP
  14061, // DigitalOcean
  20473, // Choopa / Vultr
  63949, // Akamai / Linode
  24940, // Hetzner
  213230, // Hetzner Cloud
  16276, // OVHcloud
  16509, // Amazon AWS
  14618, // Amazon AWS
  15169, // Google Cloud
  396982, // Google Cloud
  8075, // Microsoft Azure
  31898, // Oracle Cloud
  37963, // Alibaba Cloud
  45102, // Alibaba Cloud International
  45090, // Tencent Cloud
  132203, // Tencent Cloud International
  55990, // Huawei Cloud
  136907, // Huawei Cloud
  9009, // M247
  60068, // Datacamp / CDN77
  212238, // Datacamp
  21859, // Zenlayer
  60781, // Leaseweb
  28753, // Leaseweb
  16125, // Leaseweb
  51167, // Contabo
  40021, // Contabo
  25820, // IT7 Networks (BandwagonHost)
  54574, // DMIT
  9370, // Sakura Internet
  2516, // KDDI (note: keep residential KDDI out! Removed 2516 below -> replaced by ConoHa/GMO 7506)
  7506, // GMO Internet / ConoHa
  45104, // CeraNetworks
  36352, // ColoCrossing
  46562, // Performive / Total Server Solutions
  53667, // FranTech / BuyVM
  398101, // GoDaddy / VPS
  62240, // Clouvider
  49544, // i3D.net
  206092, // IPXO
  197540, // netcup
  12876, // Scaleway / Online S.A.S.
  3223, // Voxility
  49981, // WorldStream
  202425, // IP Volume
  59253, // Leaseweb Asia
  138997, // Eons / Misaka
  57695, // Misaka Network
  40676, // Psychz Networks
  8100, // QuadraNet
  29802, // HVC-AS / HIVELOCITY
  174, // Cogent (transit/hosting heavy)
  6939, // Hurricane Electric (tunnelbroker / datacenter colocation)
]);
DATACENTER_ASNS.delete(2516);

const VPN_PROVIDER_ASNS = new Set([
  9009, // M247 (heavily used by commercial VPNs)
  60068, // Datacamp Limited (NordVPN / Surfshark / Proton exits)
  212238, // Datacamp Limited
  209242, // Cloudflare WARP
  13335, // Cloudflare WARP / Gateway
  206092, // IPXO
  62240, // Clouvider
  396356, // Latitude.sh
  204957, // Surfshark
  209103, // Proton AG
  51852, // Private Layer ( VPN )
]);

const VPN_KEYWORDS_RE =
  /\b(m247|datacamp|nordvpn|expressvpn|surfshark|proton\s*ag|protonvpn|mullvad|astrill|private\s*internet\s*access|cyberghost|vyprvpn|private\s*layer|cloudflare\s*warp|tzulo)\b/i;

const DATACENTER_KEYWORDS_RE =
  /\b(cloudflare|digitalocean|vultr|choopa|constant\s*company|linode|hetzner|ovh|amazon\.com|amazonaws|aws|google\s*cloud|microsoft\s*corporation|azure|oracle\s*corporation|alibaba\s*cloud|aliyun|aliyun\s*computing|tencent\s*cloud|huawei\s*cloud|racknerd|colocrossing|contabo|leaseweb|zenlayer|bandwagon|it7\s*networks|dmit|frantech|buyvm|scaleway|netcup|quadranet|psychz|hivelocity|voxility|worldstream|clouvider|cdn77|sakura\s*internet|conoha|gmo\s*internet|misaka|akari\s*networks|serverius|hostinger|kamatera|upcloud|ionos|aruba\s*s\.p\.a|datacenter|data\s*center|hosting|vps|cloud\s*computing|dedipath|virtono|greencloud)\b/i;

function parseAsnNumber(rawAsn) {
  if (typeof rawAsn === 'number' && Number.isFinite(rawAsn)) {
    return Math.trunc(rawAsn);
  }
  if (typeof rawAsn === 'string') {
    const m = rawAsn.trim().match(/^(?:AS)?(\d+)$/i);
    if (m) return Number(m[1]);
  }
  return null;
}

export function classifyAsnAndOrg({ asn = null, org = '', isp = '' } = {}) {
  const asnNum = parseAsnNumber(asn);
  const combinedText = `${org || ''} ${isp || ''}`.trim();

  if (asnNum && VPN_PROVIDER_ASNS.has(asnNum)) {
    return {
      isDatacenter: true,
      isVpnProvider: true,
      matchedRule: `ASN:${asnNum}`,
    };
  }

  if (combinedText && VPN_KEYWORDS_RE.test(combinedText)) {
    return {
      isDatacenter: true,
      isVpnProvider: true,
      matchedRule: `ORG:${combinedText.slice(0, 48)}`,
    };
  }

  if (asnNum && DATACENTER_ASNS.has(asnNum)) {
    return {
      isDatacenter: true,
      isVpnProvider: false,
      matchedRule: `ASN:${asnNum}`,
    };
  }

  if (combinedText && DATACENTER_KEYWORDS_RE.test(combinedText)) {
    return {
      isDatacenter: true,
      isVpnProvider: false,
      matchedRule: `ORG:${combinedText.slice(0, 48)}`,
    };
  }

  return {
    isDatacenter: false,
    isVpnProvider: false,
    matchedRule: null,
  };
}
