import Link from "next/link";
// Both logos are rendered so the stylesheet can show the one that suits the light or dark appearance without a flash.
export function Brand() {
  return <Link className="brand" href="/" aria-label="San Francisco Brass Band home">
    <picture className="brand-logo-on-light"><img className="brand-logo" src="/brand/sfbb-logo.png" width={1788} height={973} alt="" /></picture>
    <picture className="brand-logo-on-dark"><img className="brand-logo" src="/brand/sfbb-logo-dark.png" width={1788} height={973} alt="" /></picture>
  </Link>;
}
