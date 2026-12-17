// Mammoth's ready-made browser version (word.ts) has the same functions as the package.
declare module "mammoth/mammoth.browser.min.js" {
  const mammoth: typeof import("mammoth");
  export default mammoth;
}
