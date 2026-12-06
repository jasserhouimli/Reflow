import { useQuery } from "@tanstack/react-query"
import {
  auth,
  files,
  nodeTypes,
  pipelines,
  runs,
  triggers,
  versions,
} from "./client"

// Central key factory: every cache entry can be invalidated by prefix.
export const queryKeys = {
  auth: ["auth"] as const,
  nodeTypes: ["node-types"] as const,
  files: ["files"] as const,
  pipelines: ["pipelines"] as const,
  pipeline: (id: string) => ["pipelines", id] as const,
  versions: (id: string) => ["pipelines", id, "versions"] as const,
  version: (id: string, versionNumber: number) =>
    ["pipelines", id, "versions", versionNumber] as const,
  runs: (pipelineId: string) => ["pipelines", pipelineId, "runs"] as const,
  task: (taskId: string) => ["tasks", taskId] as const,
  taskAttempts: (taskId: string) => ["tasks", taskId, "attempts"] as const,
  triggers: (pipelineId: string) => ["pipelines", pipelineId, "triggers"] as const,
}

export function useCurrentUser() {
  return useQuery({
    queryKey: queryKeys.auth,
    queryFn: auth.me,
    retry: false,
    // A logged-out visitor is expected: don't refetch the 401 on every route mount.
    retryOnMount: false,
    staleTime: 5 * 60_000,
  })
}

export function useNodeTypes() {
  return useQuery({
    queryKey: queryKeys.nodeTypes,
    queryFn: nodeTypes.list,
    // The catalog only changes on deploy; a page reload picks up a new build.
    staleTime: Infinity,
  })
}

export function useFiles() {
  return useQuery({
    queryKey: queryKeys.files,
    queryFn: files.list,
  })
}

export function usePipelines() {
  return useQuery({
    queryKey: queryKeys.pipelines,
    queryFn: pipelines.list,
  })
}

export function usePipeline(id: string) {
  return useQuery({
    queryKey: queryKeys.pipeline(id),
    queryFn: () => pipelines.get(id),
    enabled: Boolean(id),
  })
}

export function usePipelineVersions(id: string) {
  return useQuery({
    queryKey: queryKeys.versions(id),
    queryFn: () => pipelines.versions(id),
    enabled: Boolean(id),
  })
}

export function useVersionDetail(pipelineId: string, versionNumber: number | null) {
  return useQuery({
    queryKey: queryKeys.version(pipelineId, versionNumber ?? 0),
    queryFn: () => versions.detail(pipelineId, versionNumber!),
    enabled: versionNumber !== null,
    // Published versions are immutable.
    staleTime: Infinity,
  })
}

export function useRuns(pipelineId: string) {
  return useQuery({
    queryKey: queryKeys.runs(pipelineId),
    queryFn: () => runs.list(pipelineId),
    enabled: Boolean(pipelineId),
  })
}

export function useTaskDetail(taskId: string | null) {
  return useQuery({
    queryKey: queryKeys.task(taskId ?? ""),
    queryFn: () => runs.taskDetail(taskId!),
    enabled: taskId !== null,
    staleTime: 2_000,
  })
}

export function useTaskAttempts(taskId: string | null) {
  return useQuery({
    queryKey: queryKeys.taskAttempts(taskId ?? ""),
    queryFn: () => runs.taskAttempts(taskId!),
    enabled: taskId !== null,
    staleTime: 2_000,
  })
}

export function useTriggers(pipelineId: string) {
  return useQuery({
    queryKey: queryKeys.triggers(pipelineId),
    queryFn: () => triggers.list(pipelineId),
    enabled: Boolean(pipelineId),
  })
}
