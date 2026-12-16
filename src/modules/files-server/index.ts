/**
 * Server composition of the `files` module (Part B). A SIBLING module on purpose: `@/modules/files` is imported by other
 * modules' client components (chat, learning), so its index must stay free of server code (boundary rule IR-7) — see
 * docs/integration/PART_B_CONTRACT_REQUESTS.md. Server code (merge owner, route files) imports from here.
 */
export {
  filesRoute,
  getFilesJobHandlers,
  getFilesPort,
  getFilesRoutes,
  getFilesService,
  registerFileReferenceResolver,
} from './server';
