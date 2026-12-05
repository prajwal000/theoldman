// build.mjs bundles these files as text, so a script can carry a template it writes.
declare module '*.yml' {
  const text: string;
  export default text;
}
