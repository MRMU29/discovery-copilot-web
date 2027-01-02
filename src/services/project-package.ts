import { projectsRepo } from '@/db/repositories'
import {
  PACKAGE_MAX_BYTES,
  buildProjectPackageDocument,
  packageFileName,
  type PackageMode,
  type ProjectPackageInput,
} from '@/lib/project-export'
import { loadBrandLogoDataUrl } from '@/lib/report-export'
import { listAssumptionsByProject } from './assumptions'
import { listExperimentsByProject } from './experiments'
import { listOstNodesByProject } from './ost'
import { listReportsByProject } from './reports'

/**
 * Aggregates one project into the read-only package (§v0.2.4). The 2 MB limit
 * is enforced on UTF-8 bytes — the same unit as the import ceiling — and is a
 * refusal, not a truncation: silently dropping reports would be worse than an
 * explicit error.
 */
export type ProjectPackageResult =
  | { ok: true; html: string; bytes: number; fileName: string }
  | { ok: false; reason: 'not-found' | 'too-large'; bytes: number }

export async function buildProjectPackage(
  projectId: string,
  mode: PackageMode = 'standard',
): Promise<ProjectPackageResult> {
  const project = await projectsRepo.get(projectId)
  if (!project || project.deletedAt) return { ok: false, reason: 'not-found', bytes: 0 }

  // Read through the normalized service paths (readRow + zod defaults), never
  // the raw repos: legacy rows without `sources` would crash the renderer.
  const [assumptions, experiments, ostNodes, reports] = await Promise.all([
    listAssumptionsByProject(projectId),
    listExperimentsByProject(projectId),
    listOstNodesByProject(projectId),
    listReportsByProject(projectId),
  ])

  const input: ProjectPackageInput = { project, assumptions, experiments, ostNodes, reports }
  const html = buildProjectPackageDocument(input, await loadBrandLogoDataUrl(), mode)
  const bytes = new TextEncoder().encode(html).byteLength
  if (bytes > PACKAGE_MAX_BYTES) return { ok: false, reason: 'too-large', bytes }
  return { ok: true, html, bytes, fileName: packageFileName(project.name, mode) }
}
