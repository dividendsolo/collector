const CGNAT_V4 = /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.(\d{1,3})\.(\d{1,3})$/;

const ULA_V6 = /^fd7a:115c:a1e0(?::[0-9a-f]{0,4}){1,5}$/;

const isAddressV4 = (address: string): boolean => {
  const octets = CGNAT_V4.exec(address);
  return !!octets && octets.slice(2).every((part) => Number(part) <= 255);
};

export const isTailnetAddress = (address: string): boolean => isAddressV4(address) || ULA_V6.test(address);

export function tailnetAddress(value: string): string | null {
  const bare = value.trim().toLowerCase().split("%")[0];
  const end = bare.lastIndexOf("]");
  const unwrapped = bare.startsWith("[") && end !== -1 ? bare.slice(1, end) : bare;
  const address = unwrapped.split(":").length > 2 ? unwrapped : unwrapped.split(":")[0];
  return isTailnetAddress(address) ? address : null;
}
