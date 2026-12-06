import { useState, useEffect, useCallback, useRef, useMemo } from "react"
import { Navigate, useNavigate, useParams } from "react-router-dom"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import {
  ReactFlow, ReactFlowProvider, useReactFlow, Background, Controls, MiniMap, Handle, Position,
  applyNodeChanges, applyEdgeChanges, addEdge, MarkerType,
  type Node, type Edge, type NodeChange, type EdgeChange, type Connection,
  type NodeProps,
} from "@xyflow/react"
import "@xyflow/react/dist/style.css"
import {
  pipelines, runs, triggers, files,
  downloadArtifact, exportRowsToFile, getArtifactStatus,
  TASK_STATUSES,
  type PipelineDetail, type PipelineEdge,
  type NodeDefinition, type PipelineRun, type TaskRun, type RunLog, type RunSnapshot, type TriggerItem,
  type TaskDetail, type SourceFile,
} from "@/api/client"
import {
  queryKeys, useFiles, useNodeTypes, usePipeline, usePipelineVersions,
  useRuns, useTaskAttempts, useTaskDetail, useTriggers, useVersionDetail,
} from "@/api/queries"
import { useLogout } from "@/hooks/useLogout"
import { subscribeToRun } from "@/api/realtime"
import { ScheduleDialog } from "@/components/ScheduleDialog"
import { WebhookDialog } from "@/components/WebhookDialog"
import { EditorAiDialog } from "@/components/EditorAiDialog"
import { SqlEditor, type UpstreamNode } from "@/components/SqlEditor"
import { cronToHuman } from "@/lib/cronHelper"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Play,
  Terminal,
  ChevronUp,
  ChevronDown,
  Table,
  Sparkles,
  ArrowLeft,
  Check,
  X,
  Search,
  GripVertical,
  Database,
  FileText,
  Layers,
  Filter,
  ArrowUpDown,
  GitMerge,
  Code2,
  Sigma,
  HardDrive,
  LayoutGrid,
  Trash2,
  Loader2,
  FileEdit,
  Download,
  Clock,
  Upload,
  FileSpreadsheet,
  FileCode,
} from "lucide-react"

type FlowNodeData = {
  label: string
  nodeType: string
  configJson: string
  status?: number
} & Record<string, unknown>

const FILTER_OPS = ["equals", "notEquals", "contains", "startsWith", "greaterThan", "lessThan", "isEmpty", "isNotEmpty"]

function parseConfig(json: string): Record<string, unknown> | null {
  try {
    const v = JSON.parse(json)
    return typeof v === "object" && v !== null ? v as Record<string, unknown> : null
  } catch {
    return null
  }
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B"
  const k = 1024
  const sizes = ["B", "KB", "MB", "GB"]
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`
}

function FileReadConfigForm({ configJson, onChange }: {
  configJson: string
  onChange: (json: string) => void
}) {
  const cfg = parseConfig(configJson) ?? {}
  const queryClient = useQueryClient()
  const { data: available = [] } = useFiles()
  const [error, setError] = useState("")
  const [isDragging, setIsDragging] = useState(false)
  const [showLibrary, setShowLibrary] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const updateConfig = (patch: Record<string, unknown>) => {
    const current = parseConfig(configJson) ?? {}
    onChange(JSON.stringify({ ...current, ...patch }, null, 1))
  }
  const set = (k: string, v: unknown) => updateConfig({ [k]: v })
  const str = (k: string) => typeof cfg[k] === "string" ? cfg[k] as string : ""

  const selectFile = (f: SourceFile) => {
    const isJsonFile = f.fileName.toLowerCase().endsWith(".json")
    updateConfig({
      fileId: f.id,
      format: isJsonFile ? "json" : "csv",
    })
    setShowLibrary(false)
    setError("")
  }

  const uploadMutation = useMutation({
    mutationFn: ({ fileName, content }: { fileName: string; content: string }) =>
      files.upload(fileName, content),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.files })
      selectFile(created)
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Upload failed"),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => files.remove(id),
    onSuccess: (_result, id) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.files })
      if (str("fileId") === id) {
        updateConfig({ fileId: "" })
      }
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Failed to delete file"),
  })

  const busy = uploadMutation.isPending

  const upload = async (file: File) => {
    if (!file.name.toLowerCase().endsWith(".csv") && !file.name.toLowerCase().endsWith(".json")) {
      setError("Only .csv and .json files are supported")
      return
    }
    setError("")
    const content = await file.text()
    uploadMutation.mutate({ fileName: file.name, content })
  }

  const handleDelete = (e: React.MouseEvent, id: string) => {
    e.stopPropagation()
    deleteMutation.mutate(id)
  }

  const selectedFile = available.find(f => f.id === str("fileId"))
  const isJson = str("format") === "json"

  return (
    <div className="space-y-3">
      {/* Selected File Card */}
      {selectedFile ? (
        <div className="rounded-lg border bg-card p-3 shadow-2xs space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="p-1.5 rounded-md bg-primary/10 text-primary shrink-0">
                {selectedFile.fileName.toLowerCase().endsWith(".json") ? (
                  <FileCode className="h-4 w-4 text-blue-500" />
                ) : (
                  <FileSpreadsheet className="h-4 w-4 text-emerald-500" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-foreground truncate" title={selectedFile.fileName}>
                  {selectedFile.fileName}
                </p>
                <div className="flex items-center gap-2 text-[10px] text-muted-foreground font-mono mt-0.5">
                  <span>{formatBytes(selectedFile.sizeBytes)}</span>
                  <span>•</span>
                  <span className="uppercase">{selectedFile.contentType.includes("json") ? "JSON" : "CSV"}</span>
                </div>
              </div>
            </div>
            <button
              onClick={() => updateConfig({ fileId: "" })}
              className="text-muted-foreground hover:text-foreground text-xs p-1 rounded hover:bg-muted"
              title="Deselect file"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="flex items-center justify-between pt-1 border-t text-[11px]">
            <button
              type="button"
              onClick={() => setShowLibrary(prev => !prev)}
              className="text-primary hover:underline font-medium cursor-pointer"
            >
              {showLibrary ? "Hide library" : "Switch file"}
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="text-muted-foreground hover:text-foreground hover:underline cursor-pointer flex items-center gap-1"
            >
              <Upload className="h-3 w-3" />
              Upload new
            </button>
          </div>
        </div>
      ) : (
        /* Drag & Drop Upload Zone */
        <div
          onDragOver={e => { e.preventDefault(); setIsDragging(true) }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={e => {
            e.preventDefault()
            setIsDragging(false)
            const f = e.dataTransfer.files?.[0]
            if (f) void upload(f)
          }}
          onClick={() => fileInputRef.current?.click()}
          className={`border-2 border-dashed rounded-lg p-4 text-center cursor-pointer transition-all ${
            isDragging
              ? "border-primary bg-primary/10 shadow-sm"
              : "border-border hover:border-primary/50 hover:bg-muted/30"
          }`}
        >
          <div className="flex flex-col items-center gap-1.5">
            <div className="p-2 rounded-full bg-muted text-muted-foreground">
              {busy ? (
                <Loader2 className="h-5 w-5 animate-spin text-primary" />
              ) : (
                <Upload className="h-5 w-5" />
              )}
            </div>
            <div className="space-y-0.5">
              <p className="text-xs font-semibold text-foreground">
                {busy ? "Uploading…" : (
                  <>
                    Drop CSV or JSON here, or <span className="text-primary underline">browse file</span>
                  </>
                )}
              </p>
              <p className="text-[10px] text-muted-foreground">
                Supports .csv and .json files up to 10MB
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,.json"
        disabled={busy}
        className="hidden"
        onChange={e => {
          const f = e.target.files?.[0]
          if (f) void upload(f)
          e.target.value = ""
        }}
      />

      {error && (
        <div className="p-2 rounded bg-destructive/10 text-destructive text-xs flex items-center gap-1.5">
          <X className="h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Available Files Library */}
      {(showLibrary || !selectedFile) && available.length > 0 && (
        <div className="space-y-1.5 pt-1">
          <div className="flex items-center justify-between text-xs text-muted-foreground font-medium">
            <span>Choose from uploaded files ({available.length})</span>
            {selectedFile && (
              <button
                type="button"
                onClick={() => setShowLibrary(false)}
                className="text-[10px] text-primary hover:underline cursor-pointer"
              >
                Close
              </button>
            )}
          </div>
          <div className="max-h-44 overflow-y-auto space-y-1 border rounded-lg p-1.5 bg-muted/20 divide-y divide-border/40">
            {available.map(f => {
              const isSelected = f.id === str("fileId")
              const isJsonFile = f.fileName.toLowerCase().endsWith(".json")
              return (
                <div
                  key={f.id}
                  onClick={() => selectFile(f)}
                  className={`flex items-center justify-between p-2 rounded-md cursor-pointer transition-colors text-xs ${
                    isSelected ? "bg-primary/15 border border-primary/40 font-medium" : "hover:bg-muted/60"
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {isJsonFile ? (
                      <FileCode className="h-4 w-4 text-blue-500 shrink-0" />
                    ) : (
                      <FileSpreadsheet className="h-4 w-4 text-emerald-500 shrink-0" />
                    )}
                    <span className="truncate text-foreground font-mono">{f.fileName}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[10px] text-muted-foreground font-mono">
                      {formatBytes(f.sizeBytes)}
                    </span>
                    <Button
                      size="sm"
                      type="button"
                      variant={isSelected ? "default" : "outline"}
                      className="h-6 px-2 text-[10px] font-mono"
                      onClick={e => {
                        e.stopPropagation()
                        selectFile(f)
                      }}
                    >
                      {isSelected ? "Selected" : "Select"}
                    </Button>
                    <button
                      type="button"
                      onClick={e => void handleDelete(e, f.id)}
                      className="text-muted-foreground hover:text-destructive p-1 rounded transition-colors"
                      title="Delete file"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* Format Options */}
      {selectedFile && (
        <div className="pt-2 border-t space-y-2">
          {isJson ? (
            <div className="space-y-1">
              <label className="text-xs font-medium text-foreground block">JSON Root Path</label>
              <Input
                className="h-8 font-mono text-xs"
                placeholder="e.g. data.items (leave empty for array)"
                value={str("rootPath")}
                onChange={e => set("rootPath", e.target.value)}
              />
              <p className="text-[10px] text-muted-foreground">
                Optional dot-path to target array within the JSON document
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-foreground">Delimiter</label>
                <div className="flex gap-1">
                  {[
                    { label: "Comma (,)", val: "," },
                    { label: "Semicolon (;)", val: ";" },
                    { label: "Tab (\\t)", val: "\t" },
                    { label: "Pipe (|)", val: "|" },
                  ].map(opt => (
                    <button
                      key={opt.val}
                      type="button"
                      onClick={() => set("delimiter", opt.val)}
                      className={`h-6 px-1.5 text-[10px] font-mono rounded border transition-colors ${
                        (str("delimiter") || ",") === opt.val
                          ? "bg-primary text-primary-foreground border-primary"
                          : "bg-card text-muted-foreground hover:bg-muted"
                      }`}
                    >
                      {opt.val === "\t" ? "Tab" : opt.val}
                    </button>
                  ))}
                </div>
              </div>
              <label className="flex items-center gap-2 cursor-pointer text-xs text-foreground">
                <input
                  type="checkbox"
                  checked={cfg["hasHeader"] !== false}
                  onChange={e => set("hasHeader", e.target.checked)}
                  className="rounded border"
                />
                <span>First row contains column headers</span>
              </label>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function NodeConfigForm({ nodeType, configJson, onChange, upstreamNodes = [] }: {
  nodeType: string
  configJson: string
  onChange: (json: string) => void
  upstreamNodes?: UpstreamNode[]
}) {
  const cfg = parseConfig(configJson)
  if (cfg === null) {
    return (
      <div className="space-y-1">
        <p className="text-xs text-destructive">Invalid JSON — fix below:</p>
        <RawJson configJson={configJson} onChange={onChange} />
      </div>
    )
  }
  const set = (k: string, v: unknown) => onChange(JSON.stringify({ ...cfg, [k]: v }, null, 1))
  const str = (k: string) => typeof cfg[k] === "string" ? cfg[k] as string : ""
  const bool = (k: string, dflt: boolean) => typeof cfg[k] === "boolean" ? cfg[k] as boolean : dflt

  switch (nodeType) {
    case "file.read":
      return <FileReadConfigForm configJson={configJson} onChange={onChange} />
    case "csv.read":
      return (
        <div className="space-y-2">
          <label className="text-xs">CSV text<textarea className="w-full text-xs font-mono border rounded p-2" rows={6}
            value={str("csvText")} onChange={e => set("csvText", e.target.value)} /></label>
          <div className="flex gap-2">
            <label className="text-xs">Delimiter<Input className="h-8" value={str("delimiter") || ","}
              onChange={e => set("delimiter", e.target.value.slice(0, 1) || ",")} /></label>
            <label className="text-xs flex items-center gap-1 mt-5">
              <input type="checkbox" checked={bool("hasHeader", true)} onChange={e => set("hasHeader", e.target.checked)} /> header
            </label>
          </div>
        </div>
      )
    case "json.read":
      return (
        <div className="space-y-2">
          <label className="text-xs">JSON text<textarea className="w-full text-xs font-mono border rounded p-2" rows={6}
            value={str("jsonText")} onChange={e => set("jsonText", e.target.value)} /></label>
          <label className="text-xs">Root path<Input className="h-8 font-mono" placeholder="data.orders"
            value={str("rootPath")} onChange={e => set("rootPath", e.target.value)} /></label>
          <label className="text-xs">Upstream column (unpack mode)<Input className="h-8 font-mono"
            value={str("column")} onChange={e => set("column", e.target.value)} /></label>
        </div>
      )
    case "filter":
      return (
        <div className="space-y-2">
          <label className="text-xs">Column<Input className="h-8 font-mono"
            value={str("column")} onChange={e => set("column", e.target.value)} /></label>
          <label className="text-xs">Operator
            <select className="h-8 rounded-md border px-2 text-xs w-full" value={str("operator") || "equals"}
              onChange={e => set("operator", e.target.value)}>
              {FILTER_OPS.map(o => <option key={o} value={o}>{o}</option>)}
            </select></label>
          <label className="text-xs">Value<Input className="h-8 font-mono"
            value={str("value")} onChange={e => set("value", e.target.value)} /></label>
        </div>
      )
    case "transform":
      return (
        <div className="space-y-2">
          <label className="text-xs">Select (comma-separated)<Input className="h-8 font-mono"
            value={(cfg["select"] as string[] | undefined)?.join(", ") ?? ""}
            onChange={e => set("select", e.target.value.split(",").map(s => s.trim()).filter(Boolean))} /></label>
          <label className="text-xs">Drop columns (comma-separated)<Input className="h-8 font-mono"
            value={(cfg["dropColumns"] as string[] | undefined)?.join(", ") ?? ""}
            onChange={e => set("dropColumns", e.target.value.split(",").map(s => s.trim()).filter(Boolean))} /></label>
          <label className="text-xs">Renames (old=new, one per line)<textarea className="w-full text-xs font-mono border rounded p-2" rows={2}
            value={Object.entries((cfg["renames"] as Record<string, string> | undefined) ?? {}).map(([k, v]) => `${k}=${v}`).join("\n")}
            onChange={e => {
              const map: Record<string, string> = {}
              e.target.value.split("\n").forEach(l => {
                const i = l.indexOf("=")
                if (i > 0) map[l.slice(0, i).trim()] = l.slice(i + 1).trim()
              })
              set("renames", map)
            }} /></label>
        </div>
      )
    case "data.sql":
      return (
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-foreground">SQL Query</label>
          <SqlEditor
            value={str("query")}
            onChange={val => set("query", val)}
            upstreamNodes={upstreamNodes}
          />
        </div>
      )
    case "aggregate":
      return (
        <div className="space-y-2">
          <label className="text-xs">Group by (comma-separated)<Input className="h-8 font-mono"
            value={(cfg["groupBy"] as string[] | undefined)?.join(", ") ?? ""}
            onChange={e => set("groupBy", e.target.value.split(",").map(s => s.trim()).filter(Boolean))} /></label>
          <label className="text-xs">Operations (function:column:alias, one per line)<textarea
            className="w-full text-xs font-mono border rounded p-2" rows={3}
            placeholder={"sum:amount:total\ncount:::n"}
            value={((cfg["operations"] as Array<{ function: string; column?: string; as?: string }> | undefined) ?? [])
              .map(o => [o.function, o.column ?? "", o.as ?? ""].join(":")).join("\n")}
            onChange={e => set("operations", e.target.value.split("\n").map(l => {
              const [f, c, a] = l.split(":")
              return { function: (f ?? "").trim(), column: (c ?? "").trim(), as: (a ?? "").trim() }
            }).filter(o => o.function))} /></label>
          <p className="text-[11px] text-muted-foreground">functions: count, countDistinct, sum, avg, min, max</p>
        </div>
      )
    case "sort":
      return (
        <div className="space-y-2">
          <label className="text-xs">Order by (column:direction, one per line)<textarea
            className="w-full text-xs font-mono border rounded p-2" rows={3} placeholder={"amount:desc\ncountry:asc"}
            value={((cfg["orderBy"] as Array<{ column: string; direction?: string }> | undefined) ?? [])
              .map(o => `${o.column}:${o.direction ?? "asc"}`).join("\n")}
            onChange={e => set("orderBy", e.target.value.split("\n").map(l => {
              const [c, d] = l.split(":")
              return { column: (c ?? "").trim(), direction: (d ?? "asc").trim() }
            }).filter(o => o.column))} /></label>
        </div>
      )
    case "join":
      return (
        <div className="space-y-2">
          <label className="text-xs">On (shared key)<Input className="h-8 font-mono"
            value={str("on")} onChange={e => set("on", e.target.value)} /></label>
          <div className="flex gap-2">
            <label className="text-xs">Left key<Input className="h-8 font-mono"
              value={str("leftOn")} onChange={e => set("leftOn", e.target.value)} /></label>
            <label className="text-xs">Right key<Input className="h-8 font-mono"
              value={str("rightOn")} onChange={e => set("rightOn", e.target.value)} /></label>
          </div>
          <label className="text-xs">How
            <select className="h-8 rounded-md border px-2 text-xs w-full" value={str("how") || "inner"}
              onChange={e => set("how", e.target.value)}>
              <option value="inner">inner</option>
              <option value="left">left</option>
            </select></label>
        </div>
      )
    case "data.output":
      return (
        <div className="space-y-2">
          <label className="text-xs">Format
            <select className="h-8 rounded-md border px-2 text-xs w-full" value={str("format") || "json"}
              onChange={e => set("format", e.target.value)}>
              <option value="json">json</option>
              <option value="csv">csv</option>
            </select></label>
          <label className="text-xs">File name (optional)<Input className="h-8 font-mono"
            value={str("fileName")} onChange={e => set("fileName", e.target.value)} /></label>
        </div>
      )
    default:
      return <RawJson configJson={configJson} onChange={onChange} />
  }
}

function RawJson({ configJson, onChange }: { configJson: string; onChange: (j: string) => void }) {
  return <textarea className="w-full text-xs font-mono border rounded p-2" rows={8} value={configJson} onChange={e => onChange(e.target.value)} />
}

function getNodeIcon(type: string, category?: string) {
  switch (type) {
    case "file.read":
    case "csv.read":
    case "json.read":
      return <FileText className="h-3.5 w-3.5" />
    case "trigger.payload":
      return <Database className="h-3.5 w-3.5" />
    case "filter":
      return <Filter className="h-3.5 w-3.5" />
    case "sort":
      return <ArrowUpDown className="h-3.5 w-3.5" />
    case "join":
      return <GitMerge className="h-3.5 w-3.5" />
    case "transform":
      return <Layers className="h-3.5 w-3.5" />
    case "data.sql":
      return <Code2 className="h-3.5 w-3.5" />
    case "aggregate":
      return <Sigma className="h-3.5 w-3.5" />
    case "data.output":
      return <HardDrive className="h-3.5 w-3.5" />
    default:
      if (category === "Sources") return <Database className="h-3.5 w-3.5" />
      if (category === "Transform") return <Layers className="h-3.5 w-3.5" />
      if (category === "Analysis") return <Code2 className="h-3.5 w-3.5" />
      if (category === "Sinks") return <HardDrive className="h-3.5 w-3.5" />
      return <Layers className="h-3.5 w-3.5" />
  }
}

function getCategoryIcon(cat: string) {
  switch (cat) {
    case "Sources":
      return <Database className="h-3 w-3" />
    case "Transform":
      return <Layers className="h-3 w-3" />
    case "Analysis":
      return <Code2 className="h-3 w-3" />
    case "Sinks":
      return <HardDrive className="h-3 w-3" />
    default:
      return <Layers className="h-3 w-3" />
  }
}

function PipelineNodeView({ id, data, selected }: NodeProps) {
  const d = data as unknown as FlowNodeData & { category?: string }
  const isRunning = d.status === 2
  const isFailed = d.status === 4

  const statusBorder = selected
    ? "ring-2 ring-primary border-primary"
    : isFailed
    ? "border-destructive/80"
    : "border-border"

  return (
    <div className={`rounded-lg border bg-card px-3 py-2.5 shadow-2xs min-w-44 transition-all ${statusBorder}`}>
      <Handle type="target" position={Position.Left} className="!w-2.5 !h-2.5 !bg-muted-foreground/60" />
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-muted-foreground shrink-0">
            {getNodeIcon(d.nodeType, d.category)}
          </span>
          <div className="text-xs font-semibold truncate text-foreground">{d.label}</div>
        </div>
        {isRunning && (
          <Loader2 className="h-3 w-3 animate-spin text-muted-foreground shrink-0" />
        )}
        {isFailed && (
          <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-destructive/15 text-destructive font-medium shrink-0">
            <X className="h-3 w-3" />
            error
          </span>
        )}
      </div>
      <div className="flex items-center justify-between gap-1.5 mt-2">
        <span className="text-[9px] px-1.5 py-0.5 rounded font-mono font-medium inline-block bg-muted/80 text-muted-foreground border border-border/40">
          {d.nodeType}
        </span>
        <span className="text-[10px] font-mono text-muted-foreground truncate" title={`Table name: ${id}`}>
          ({id})
        </span>
      </div>
      <Handle type="source" position={Position.Right} className="!w-2.5 !h-2.5 !bg-muted-foreground/60" />
    </div>
  )
}

const nodeTypesMap = { pipelineNode: PipelineNodeView }

function RunStatusBadge({ status, className = "" }: { status: number; className?: string }) {
  switch (status) {
    case 2: // Completed
      return (
        <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 font-medium ${className}`}>
          <Check className="h-2.5 w-2.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>Completed</span>
        </span>
      )
    case 3: // Failed
      return (
        <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-400 font-medium ${className}`}>
          <X className="h-2.5 w-2.5 text-rose-600 dark:text-rose-400 shrink-0" />
          <span>Failed</span>
        </span>
      )
    case 1: // Running
      return (
        <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-400 font-medium ${className}`}>
          <Loader2 className="h-2.5 w-2.5 animate-spin text-blue-600 dark:text-blue-400 shrink-0" />
          <span>Running</span>
        </span>
      )
    case 4: // Cancelled
      return (
        <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-border/60 bg-muted/40 text-muted-foreground font-medium ${className}`}>
          <X className="h-2.5 w-2.5 text-muted-foreground shrink-0" />
          <span>Cancelled</span>
        </span>
      )
    case 0: // Queued
    default:
      return (
        <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400 font-medium ${className}`}>
          <Clock className="h-2.5 w-2.5 text-amber-600 dark:text-amber-400 shrink-0" />
          <span>Queued</span>
        </span>
      )
  }
}

function TaskStatusBadge({ status, className = "" }: { status: number; className?: string }) {
  switch (status) {
    case 3: // Completed
      return (
        <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 font-medium ${className}`}>
          <Check className="h-2.5 w-2.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span>Completed</span>
        </span>
      )
    case 4: // Failed
      return (
        <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-400 font-medium ${className}`}>
          <X className="h-2.5 w-2.5 text-rose-600 dark:text-rose-400 shrink-0" />
          <span>Failed</span>
        </span>
      )
    case 2: // Running
      return (
        <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-400 font-medium ${className}`}>
          <Loader2 className="h-2.5 w-2.5 animate-spin text-blue-600 dark:text-blue-400 shrink-0" />
          <span>Running</span>
        </span>
      )
    case 5: // RetryScheduled
      return (
        <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400 font-medium ${className}`}>
          <Clock className="h-2.5 w-2.5 text-amber-600 dark:text-amber-400 shrink-0" />
          <span>Retrying</span>
        </span>
      )
    case 6: // Cancelled
    case 7: // Skipped
      return (
        <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-border/60 bg-muted/40 text-muted-foreground font-medium ${className}`}>
          <X className="h-2.5 w-2.5 text-muted-foreground shrink-0" />
          <span>{TASK_STATUSES[status] ?? "Skipped"}</span>
        </span>
      )
    case 0: // Pending
    case 1: // Ready
    default:
      return (
        <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-border/60 bg-muted/40 text-muted-foreground font-medium ${className}`}>
          <Clock className="h-2.5 w-2.5 text-muted-foreground shrink-0" />
          <span>{TASK_STATUSES[status] ?? "Pending"}</span>
        </span>
      )
  }
}

const toFlow = (d: PipelineDetail, defs?: NodeDefinition[]): Node[] =>
  d.nodes.map(n => ({
    id: n.nodeId,
    type: "pipelineNode",
    position: { x: n.positionX, y: n.positionY },
    data: {
      label: n.label || n.nodeId,
      nodeType: n.nodeType,
      configJson: n.configJson,
      category: defs?.find(def => def.type === n.nodeType)?.category,
    },
  }))

// Connections must stay readable when fitView zooms a wide graph out. The
// library default is a 1px light-grey line, which shrinks below a pixel and
// effectively disappears at 0.5 zoom.
const EDGE_COLOR = "#64748b"

function parseUtcDate(dateStr: string | null | undefined): number {
  if (!dateStr) return Date.now()
  const normalized = dateStr.endsWith("Z") || dateStr.includes("+") ? dateStr : `${dateStr}Z`
  return new Date(normalized).getTime()
}

const edgeVisuals = () => ({
  type: "smoothstep" as const,
  style: { stroke: EDGE_COLOR, strokeWidth: 2 },
  markerEnd: { type: MarkerType.ArrowClosed, color: EDGE_COLOR, width: 18, height: 18 },
})

const toFlowEdges = (edges: PipelineEdge[]): Edge[] =>
  edges.map((e, i) => ({
    ...edgeVisuals(),
    id: `e${i}-${e.sourceNodeId}-${e.targetNodeId}`,
    source: e.sourceNodeId,
    target: e.targetNodeId,
  }))

const snapshot = (name: string, nodes: Node[], edges: Edge[]) =>
  JSON.stringify({
    name,
    nodes: nodes.map(n => {
      const d = n.data as unknown as FlowNodeData
      return {
        id: n.id,
        position: { x: Math.round(n.position.x), y: Math.round(n.position.y) },
        data: { label: d.label, nodeType: d.nodeType, configJson: d.configJson },
      }
    }),
    edges: edges.map(e => ({ s: e.source, t: e.target })),
  })

function getTaskOutputFormat(task: TaskDetail | TaskRun | null): "csv" | "json" {
  if (!task) return "csv"
  const cfgStr = "configJson" in task ? task.configJson : null
  if (cfgStr) {
    try {
      const cfg = JSON.parse(cfgStr)
      if (typeof cfg?.format === "string" && cfg.format.toLowerCase() === "json") return "json"
      if (typeof cfg?.fileName === "string" && cfg.fileName.toLowerCase().endsWith(".json")) return "json"
    } catch {}
  }
  return "csv"
}

export function PipelineEditorPage() {
  const { pipelineId } = useParams<{ pipelineId: string }>()

  if (!pipelineId) return <Navigate to="/pipelines" replace />

  return (
    <ReactFlowProvider>
      <PipelineEditor pipelineId={pipelineId} />
    </ReactFlowProvider>
  )
}

function PipelineEditor({ pipelineId }: { pipelineId: string }) {
  const { screenToFlowPosition } = useReactFlow()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const logout = useLogout()

  const { data: detail, error: detailError } = usePipeline(pipelineId)
  const { data: defs = [] } = useNodeTypes()
  const { data: runList = [] } = useRuns(pipelineId)
  const { data: triggerList = [] } = useTriggers(pipelineId)
  const { data: versionList = [] } = usePipelineVersions(pipelineId)

  const defsRef = useRef<NodeDefinition[]>([])
  useEffect(() => { defsRef.current = defs }, [defs])

  const [name, setName] = useState("")
  const [nodes, setNodes] = useState<Node[]>([])
  const [edges, setEdges] = useState<Edge[]>([])
  const [savedSnap, setSavedSnap] = useState("")
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [nodeIdInput, setNodeIdInput] = useState("")
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null)
  const [activeView, setActiveView] = useState<"canvas" | "runs" | "triggers" | "versions">("canvas")
  const [paletteQuery, setPaletteQuery] = useState("")
  const [now, setNow] = useState(() => Date.now())
  const [msg, setMsg] = useState("")
  const [err, setErr] = useState("")

  const [runId, setRunId] = useState<string | null>(null)
  const [activeRunState, setActiveRunState] = useState<PipelineRun | null>(null)
  const [consoleOpen, setConsoleOpen] = useState(false)
  const [consoleTab, setConsoleTab] = useState<"logs" | "output" | "tasks">("logs")
  const [tasks, setTasks] = useState<TaskRun[]>([])
  const [logs, setLogs] = useState<RunLog[]>([])
  const [taskDetailId, setTaskDetailId] = useState<string | null>(null)
  const { data: taskDetailData = null } = useTaskDetail(taskDetailId)
  const { data: attemptsData = [] } = useTaskAttempts(taskDetailId)
  // Disabled queries keep their last data; hide it when nothing is selected.
  const taskDetail = taskDetailId ? taskDetailData : null
  const attempts = taskDetailId ? attemptsData : []

  const selectTask = (id: string | null) => setTaskDetailId(id)

  const [versionNumber, setVersionNumber] = useState<number | null>(null)
  const { data: versionDetail } = useVersionDetail(pipelineId, versionNumber)
  const [artifactStatuses, setArtifactStatuses] = useState<Record<string, "ready" | "uploading" | "failed" | "none">>({})

  useEffect(() => {
    if (!runId || !tasks || tasks.length === 0) return
    const outputTasks = tasks.filter(t => t.nodeType === "data.output" && t.status === 3)
    if (outputTasks.length === 0) return

    let alive = true
    const checkStatuses = async () => {
      for (const t of outputTasks) {
        if (artifactStatuses[t.nodeId] === "ready") continue
        try {
          const res = await getArtifactStatus(runId, t.nodeId)
          if (alive && res?.status) {
            setArtifactStatuses(prev => ({ ...prev, [t.nodeId]: res.status }))
          }
        } catch {
          if (alive) setArtifactStatuses(prev => ({ ...prev, [t.nodeId]: "ready" }))
        }
      }
    }

    void checkStatuses()
    const needsPolling = outputTasks.some(t => artifactStatuses[t.nodeId] === "uploading" || !artifactStatuses[t.nodeId])
    if (!needsPolling) return

    const timer = setInterval(() => {
      void checkStatuses()
    }, 2000)
    return () => { alive = false; clearInterval(timer) }
  }, [runId, tasks, artifactStatuses])

  const [scheduleDialogOpen, setScheduleDialogOpen] = useState(false)
  const [webhookDialogOpen, setWebhookDialogOpen] = useState(false)
  const [aiDialogOpen, setAiDialogOpen] = useState(false)

  const say = (m: string) => { setMsg(m); setErr("") }
  const fail = (e: unknown) => {
    setErr(typeof e === "string" ? e : e instanceof Error ? e.message : "Failed")
    setMsg("")
  }

  // Keep the editable canvas draft in sync with fresh server data. The query
  // only changes after the editor itself saves/publishes, so local edits are
  // not clobbered by background refetches.
  useEffect(() => {
    if (!detail) return
    const flowNodes = toFlow(detail, defsRef.current)
    const flowEdges = toFlowEdges(detail.edges)
    setName(detail.name)
    setNodes(flowNodes)
    setEdges(flowEdges)
    setSavedSnap(snapshot(detail.name, flowNodes, flowEdges))
  }, [detail, defs])

  const reload = async () => {
    try {
      const fresh = await pipelines.get(pipelineId)
      queryClient.setQueryData(queryKeys.pipeline(pipelineId), fresh)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.runs(pipelineId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.triggers(pipelineId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.versions(pipelineId) }),
      ])
    } catch (e) {
      fail(e)
    }
  }

  // Merge a live run update into the cached run history without dropping
  // entries that were fetched from the server.
  const upsertRun = useCallback((run: PipelineRun) => {
    queryClient.setQueryData<PipelineRun[]>(queryKeys.runs(pipelineId), prev => {
      const list = prev ?? []
      const index = list.findIndex(x => x.id === run.id)
      if (index < 0) return [run, ...list]
      const next = [...list]
      next[index] = run
      return next
    })
  }, [pipelineId, queryClient])

  const saveMutation = useMutation({
    mutationFn: async () => {
      const outNodes = nodes.map(n => {
        const d = n.data as unknown as FlowNodeData
        JSON.parse(d.configJson)
        return {
          nodeId: n.id, nodeType: d.nodeType, configJson: d.configJson,
          label: d.label === n.id ? null : d.label,
          positionX: Math.round(n.position.x), positionY: Math.round(n.position.y),
        }
      })
      const outEdges = edges.map(e => ({ sourceNodeId: e.source, targetNodeId: e.target }))
      await pipelines.update(pipelineId, { name, nodes: outNodes, edges: outEdges })
    },
    onSuccess: async () => { say("Saved"); await reload() },
    onError: fail,
  })

  const runMutation = useMutation({
    mutationFn: () => runs.start(pipelineId),
    onSuccess: (id) => {
      setRunId(id)
      setActiveRunState({
        id,
        pipelineId,
        versionNumber: detail?.currentVersion ?? 1,
        status: 1,
        triggerKind: "manual",
        error: null,
        createdAt: new Date().toISOString(),
        startedAt: new Date().toISOString(),
        completedAt: null,
      })
      selectTask(null)
      setConsoleOpen(true)
      setConsoleTab("logs")
      say("Run started")
      queryClient.invalidateQueries({ queryKey: queryKeys.runs(pipelineId) })
    },
    onError: fail,
  })

  const publishMutation = useMutation({
    mutationFn: () => pipelines.publish(pipelineId),
    onSuccess: async (r) => { say(`Published v${r.version}`); await reload() },
    onError: fail,
  })

  const validateMutation = useMutation({
    mutationFn: () => pipelines.validate(pipelineId),
    onSuccess: (r) => {
      if (r.valid) say("Pipeline is valid")
      else fail(r.errors.join("; "))
    },
    onError: fail,
  })

  const deleteMutation = useMutation({
    mutationFn: () => pipelines.remove(pipelineId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.pipelines })
      navigate("/pipelines")
    },
    onError: fail,
  })

  const cancelRunMutation = useMutation({
    mutationFn: (id: string) => runs.cancel(id),
    onSuccess: reload,
    onError: fail,
  })

  const retryTaskMutation = useMutation({
    mutationFn: (taskId: string) => runs.retryTask(taskId),
    onSuccess: reload,
    onError: fail,
  })

  const toggleTriggerMutation = useMutation({
    mutationFn: (trigger: TriggerItem) =>
      triggers.updateSchedule(pipelineId, trigger.id, { isEnabled: !trigger.isEnabled }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.triggers(pipelineId) }),
    onError: fail,
  })

  const removeTriggerMutation = useMutation({
    mutationFn: (triggerId: string) => triggers.remove(pipelineId, triggerId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.triggers(pipelineId) }),
    onError: fail,
  })

  const isSaving = saveMutation.isPending
  const isRunningTest = runMutation.isPending
  const isPublishing = publishMutation.isPending
  const isValidating = validateMutation.isPending
  const isDeleting = deleteMutation.isPending
  const isCancellingRun = cancelRunMutation.isPending

  useEffect(() => {
    document.title = name ? `${name} · Reflow` : "Reflow"
    return () => {
      document.title = "Reflow"
    }
  }, [name])

  useEffect(() => {
    const handleGlobalKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        setAiDialogOpen(prev => !prev)
      }
    }
    window.addEventListener("keydown", handleGlobalKey)
    return () => window.removeEventListener("keydown", handleGlobalKey)
  }, [])

  const handleApplyAiDraft = (newNodes: Node[], newEdges: Edge[], mode: "replace" | "append") => {
    if (mode === "replace") {
      setNodes(newNodes)
      setEdges(newEdges)
      say(`Replaced canvas with ${newNodes.length} AI-generated nodes`)
    } else {
      const existingIds = new Set(nodes.map(n => n.id))
      const idMap = new Map<string, string>()
      const maxX = nodes.reduce((max, n) => Math.max(max, n.position.x), 0)
      const offsetX = nodes.length > 0 ? maxX + 320 : 0

      const mappedNodes: Node[] = newNodes.map(n => {
        let uniqueId = n.id
        let counter = 1
        while (existingIds.has(uniqueId)) {
          counter++
          uniqueId = `${n.id}_${counter}`
        }
        existingIds.add(uniqueId)
        idMap.set(n.id, uniqueId)

        return {
          ...n,
          id: uniqueId,
          position: { x: n.position.x + offsetX, y: n.position.y },
          data: {
            ...n.data,
            label: n.data.label === n.id ? uniqueId : n.data.label,
          },
        }
      })

      const mappedEdges: Edge[] = newEdges.map(e => {
        const newSource = idMap.get(e.source) ?? e.source
        const newTarget = idMap.get(e.target) ?? e.target
        return {
          ...e,
          id: `e-${newSource}-${newTarget}`,
          source: newSource,
          target: newTarget,
        }
      })

      setNodes(prev => [...prev, ...mappedNodes])
      setEdges(prev => [...prev, ...mappedEdges])
      say(`Added ${mappedNodes.length} nodes to canvas`)
    }
  }

  const dirty = savedSnap !== "" && savedSnap !== snapshot(name, nodes, edges)

  const paletteGroups = (() => {
    const q = paletteQuery.trim().toLowerCase()
    const filtered = q
      ? defs.filter(d => (d.displayName + " " + d.type + " " + d.description).toLowerCase().includes(q))
      : defs
    const groups = new Map<string, NodeDefinition[]>()
    for (const d of filtered) {
      const list = groups.get(d.category) ?? []
      list.push(d)
      groups.set(d.category, list)
    }
    return [...groups.entries()]
  })()

  const upstreamNodes = useMemo(() => {
    if (!selectedId) return []
    const incomingSources = new Set(edges.filter(e => e.target === selectedId).map(e => e.source))
    return nodes
      .filter(n => incomingSources.has(n.id))
      .map(n => ({
        id: n.id,
        label: (n.data as unknown as FlowNodeData)?.label || n.id,
        nodeType: (n.data as unknown as FlowNodeData)?.nodeType || "",
      }))
  }, [edges, nodes, selectedId])

  const paintStatuses = (t: TaskRun[]) => {
    const byNode = new Map(t.map(x => [x.nodeId, x.status] as const))
    setNodes(prev => prev.map(n => ({ ...n, data: { ...n.data, status: byNode.get(n.id) } })))
    setEdges(prev => prev.map(e => {
      const s = byNode.get(e.source)
      return {
        ...e,
        animated: s === 2,
        style: s === 3 ? { stroke: "#22c55e", strokeWidth: 2 }
          : s === 4 ? { stroke: "#ef4444", strokeWidth: 2 }
          : s === 2 ? { stroke: "#3b82f6", strokeWidth: 2 }
          : undefined,
      }
    }))
  }

  const autoLayout = () => {
    const incoming = new Map<string, string[]>()
    const outgoing = new Map<string, string[]>()
    for (const n of nodes) { incoming.set(n.id, []); outgoing.set(n.id, []) }
    for (const e of edges) {
      outgoing.get(e.source)?.push(e.target)
      incoming.get(e.target)?.push(e.source)
    }
    const depth = new Map<string, number>()
    const visit = (id: string, d: number, stack: Set<string>) => {
      if (stack.has(id)) return
      if ((depth.get(id) ?? -1) >= d) return
      depth.set(id, d)
      stack.add(id)
      for (const next of outgoing.get(id) ?? []) visit(next, d + 1, stack)
      stack.delete(id)
    }
    for (const n of nodes) if ((incoming.get(n.id) ?? []).length === 0) visit(n.id, 0, new Set())
    for (const n of nodes) if (!depth.has(n.id)) visit(n.id, 0, new Set())
    const layers = new Map<number, string[]>()
    for (const [id, d] of depth) {
      const list = layers.get(d) ?? []
      list.push(id)
      layers.set(d, list)
    }
    const pos = new Map<string, { x: number; y: number }>()
    for (const [d, ids] of [...layers.entries()].sort((a, b) => a[0] - b[0]))
      ids.sort().forEach((id, i) => pos.set(id, { x: 80 + d * 300, y: 80 + i * 150 }))
    setNodes(ns => ns.map(n => ({ ...n, position: pos.get(n.id) ?? n.position })))
    say("Auto-layout applied — Save to keep it")
  }

  const deleteSelection = useCallback(() => {
    if (selectedId) {
      setNodes(ns => ns.filter(n => n.id !== selectedId))
      setEdges(es => es.filter(e => e.source !== selectedId && e.target !== selectedId))
      setSelectedId(null)
    } else if (selectedEdgeId) {
      setEdges(es => es.filter(e => e.id !== selectedEdgeId))
      setSelectedEdgeId(null)
    }
  }, [selectedId, selectedEdgeId])

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable) return
      if (e.key === "Delete" || e.key === "Backspace") deleteSelection()
    }
    window.addEventListener("keydown", h)
    return () => window.removeEventListener("keydown", h)
  }, [deleteSelection])

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    if (!runId) return
    let alive = true
    const handleSnapshot = (snapshot?: RunSnapshot) => {
      if (!alive) return
      if (snapshot) {
        setTasks(snapshot.tasks)
        setLogs(snapshot.logs)
        paintStatuses(snapshot.tasks)
        setActiveRunState(snapshot.run)
        upsertRun(snapshot.run)
      } else {
        Promise.all([runs.tasks(runId), runs.logs(runId), runs.get(runId)])
          .then(([t, l, r]) => {
            if (!alive) return
            setTasks(t); setLogs(l); paintStatuses(t)
            setActiveRunState(r)
            upsertRun(r)
          })
          .catch(() => {})
      }
    }
    const stopSignalR = subscribeToRun(runId, handleSnapshot)
    return () => { alive = false; stopSignalR() }
  }, [runId, upsertRun])

  const onNodesChange = useCallback(
    (changes: NodeChange[]) => setNodes(ns => applyNodeChanges(changes, ns) as Node[]), [])
  const onEdgesChange = useCallback(
    (changes: EdgeChange[]) => setEdges(es => applyEdgeChanges(changes, es)), [])
  const onConnect = useCallback(
    (c: Connection) => setEdges(es => addEdge({ ...c, ...edgeVisuals() }, es)), [])

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    const type = e.dataTransfer.getData("application/reflow-nodetype")
    if (!type) return
    // Convert screen coordinates through React Flow's current pan/zoom
    // transform; DOM offsets only line up at the default viewport.
    const point = screenToFlowPosition({ x: e.clientX, y: e.clientY })
    const definition = defs.find(d => d.type === type)
    const baseName = (definition?.displayName || type.split('.').pop() || "node")
      .toLowerCase().replace(/[^a-z0-9_]/g, "_").replace(/^_+|_+$/g, "") || "node"
    let id = baseName
    let counter = 1
    while (nodes.some(n => n.id === id)) {
      counter++
      id = `${baseName}_${counter}`
    }
    setNodes(ns => [...ns, {
      id, type: "pipelineNode",
      position: { x: point.x - 70, y: point.y - 30 },
      data: {
        label: definition?.displayName ?? type,
        nodeType: type,
        configJson: type === "data.sql" ? "{\"query\":\"SELECT * FROM input\"}" : "{}",
        category: definition?.category,
      },
    }])
  }, [defs, screenToFlowPosition, nodes])

  const selected = nodes.find(n => n.id === selectedId)

  useEffect(() => {
    if (selectedId) {
      setNodeIdInput(selectedId)
    }
  }, [selectedId])

  const commitNodeIdChange = () => {
    if (!selectedId) return
    const clean = nodeIdInput.trim().toLowerCase().replace(/[^a-z0-9_]/g, "_").replace(/^_+|_+$/g, "")
    if (!clean) {
      setNodeIdInput(selectedId)
      return
    }
    if (clean === selectedId) return
    if (nodes.some(n => n.id === clean)) {
      say(`Table name '${clean}' is already in use by another node`)
      setNodeIdInput(selectedId)
      return
    }

    const oldId = selectedId
    setNodes(ns => ns.map(n => n.id === oldId ? { ...n, id: clean } : n))
    setEdges(es => es.map(e => ({
      ...e,
      source: e.source === oldId ? clean : e.source,
      target: e.target === oldId ? clean : e.target,
    })))
    setSelectedId(clean)
    setNodeIdInput(clean)
    say(`Renamed table to '${clean}'`)
  }
  const activeRun = (runId && activeRunState?.id === runId) ? activeRunState : (runList.find(r => r.id === runId) ?? activeRunState)
  const patchSelected = (patch: Partial<FlowNodeData>) => {
    if (!selectedId) return
    setNodes(ns => ns.map(n => n.id === selectedId ? { ...n, data: { ...n.data, ...patch } } : n))
  }

  const save = () => { if (!isSaving) saveMutation.mutate() }
  const handleRunTest = () => { if (!isRunningTest) runMutation.mutate() }
  const handlePublish = () => { if (!isPublishing) publishMutation.mutate() }
  const handleValidate = () => { if (!isValidating) validateMutation.mutate() }
  const removePipeline = () => {
    if (!window.confirm(`Delete pipeline "${name}" and all its runs?`)) return
    if (!isDeleting) deleteMutation.mutate()
  }
  const handleCancelRun = (id: string) => { if (!isCancellingRun) cancelRunMutation.mutate(id) }

  const outputPreview = (taskDetail?.outputJson ?? null) ? (() => {
    try {
      const rows = JSON.parse(taskDetail!.outputJson!) as Array<Record<string, string | null>>
      if (!Array.isArray(rows) || rows.length === 0) return null
      const cols = Object.keys(rows[0])
      return { cols, rows: rows.slice(0, 50), total: rows.length }
    } catch { return null }
  })() : null

  const handleDownloadTaskOutput = async (task: TaskDetail, format: "csv" | "json") => {
    if (runId && task.nodeType === "data.output") {
      try {
        await downloadArtifact(runId, task.nodeId)
        say(`Downloaded artifact for ${task.nodeId}`)
        return
      } catch (err) {
        console.warn("Server artifact download failed, falling back to client export:", err)
      }
    }

    if (task.outputJson) {
      try {
        const rows = JSON.parse(task.outputJson) as Array<Record<string, unknown>>
        if (Array.isArray(rows) && rows.length > 0) {
          exportRowsToFile(rows, `${task.nodeId}_output.${format}`, format)
          say(`Downloaded ${task.nodeId} as ${format.toUpperCase()}`)
          return
        }
      } catch (err) {
        console.error("Failed to parse output JSON:", err)
      }
    }

    say("No output rows available to download")
  }

  if (!detail) {
    return (
      <div className="h-screen flex flex-col bg-background text-foreground">
        <div className="flex items-center justify-between px-4 py-2 border-b bg-card shrink-0">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="sm" className="h-8 w-8 p-0 text-muted-foreground" onClick={() => navigate("/pipelines")}>
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <Skeleton className="h-5 w-40 rounded" />
            <Skeleton className="h-5 w-24 rounded-md" />
          </div>
          <div className="flex items-center gap-2">
            <Skeleton className="h-8 w-20 rounded-md" />
            <Skeleton className="h-8 w-16 rounded-md" />
          </div>
        </div>
        <div className="flex-1 flex overflow-hidden">
          <div className="flex-1 flex items-center justify-center p-8">
            {err || detailError ? (
              <p className="text-destructive text-xs bg-destructive/10 border border-destructive/20 p-4 rounded-lg">
                {err || detailError?.message}
              </p>
            ) : (
              <div className="space-y-3 text-center">
                <Skeleton className="h-10 w-10 rounded-lg mx-auto" />
                <Skeleton className="h-3 w-32 mx-auto rounded" />
              </div>
            )}
          </div>
          <div className="w-80 border-l bg-card p-4 space-y-3 hidden md:block">
            <Skeleton className="h-4 w-24 rounded" />
            <div className="space-y-2 pt-2">
              <Skeleton className="h-12 w-full rounded-md" />
              <Skeleton className="h-12 w-full rounded-md" />
              <Skeleton className="h-12 w-full rounded-md" />
            </div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="h-screen flex flex-col bg-background text-foreground">
      {/* Top Header */}
      <div className="flex items-center justify-between px-4 py-2 border-b bg-card shrink-0">
        {/* Left: Back + Name + Status */}
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground" onClick={() => navigate("/pipelines")} title="Back to Pipelines">
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div className="flex items-center gap-2">
            <Input
              value={name}
              onChange={e => setName(e.target.value)}
              className="w-48 h-8 text-sm font-semibold border-transparent hover:border-border focus:border-border transition-colors px-2"
              placeholder="Pipeline Name"
            />
            <div className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md border border-border/60 bg-muted/30 text-xs">
              {detail.status === 1 ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span className="font-semibold text-foreground">Published</span>
                </>
              ) : (
                <>
                  <FileEdit className="h-3.5 w-3.5 text-muted-foreground" />
                  <span className="font-medium text-muted-foreground">Draft</span>
                </>
              )}
              <span className="text-muted-foreground/30">|</span>
              <span className="font-mono text-[11px] text-muted-foreground font-normal">v{detail.currentVersion}</span>
            </div>
            {dirty && (
              <span className="text-[11px] text-amber-600 dark:text-amber-400 font-medium px-2 py-0.5 rounded-md border border-amber-500/25 bg-amber-500/10">
                unsaved
              </span>
            )}
          </div>
        </div>

        {/* Center: View Switcher Segmented Control */}
        <div className="flex items-center p-0.5 rounded-lg bg-muted/60 border text-xs">
          <button
            onClick={() => setActiveView("canvas")}
            className={`px-3 py-1 rounded-md font-medium transition-all ${
              activeView === "canvas" ? "bg-background shadow-xs text-foreground" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Canvas
          </button>
          <button
            onClick={() => setActiveView("runs")}
            className={`px-3 py-1 rounded-md font-medium transition-all flex items-center gap-1.5 ${
              activeView === "runs" ? "bg-background shadow-xs text-foreground" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Runs & Logs
            {activeRun && activeRun.status < 2 && (
              <Loader2 className="h-2.5 w-2.5 animate-spin text-blue-500" />
            )}
          </button>
          <button
            onClick={() => setActiveView("triggers")}
            className={`px-3 py-1 rounded-md font-medium transition-all flex items-center gap-1.5 ${
              activeView === "triggers" ? "bg-background shadow-xs text-foreground" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Triggers & Schedules
            {triggerList.length > 0 && (
              <span className="text-[10px] px-1 py-0.2 rounded bg-muted-foreground/15 font-mono">{triggerList.length}</span>
            )}
          </button>
          <button
            onClick={() => setActiveView("versions")}
            className={`px-3 py-1 rounded-md font-medium transition-all ${
              activeView === "versions" ? "bg-background shadow-xs text-foreground" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Versions
          </button>
        </div>

        {/* Right: Actions */}
        <div className="flex items-center gap-2">
          {msg && <span className="text-xs text-emerald-600 font-medium px-2">{msg}</span>}
          {err && <span className="text-xs text-destructive font-medium px-2">{err}</span>}
          <Button
            size="sm"
            variant={dirty ? "default" : "outline"}
            className="h-8 text-xs font-medium gap-1.5 min-w-[68px]"
            onClick={save}
            disabled={isSaving}
          >
            {isSaving ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Saving...
              </>
            ) : (
              "Save"
            )}
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-8 text-xs font-medium gap-1.5 border-blue-500/30 hover:border-blue-500/60 hover:bg-blue-500/5 text-foreground"
            onClick={() => setAiDialogOpen(true)}
            title="Generate or extend workflow using AI (Ctrl+K)"
          >
            <Sparkles className="h-3.5 w-3.5 text-blue-500" />
            AI Assistant
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="h-8 text-xs font-medium gap-1.5 min-w-[88px]"
            onClick={handleRunTest}
            disabled={isRunningTest}
          >
            {isRunningTest ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-600" />
                Starting...
              </>
            ) : (
              <>
                <Play className="h-3 w-3 text-emerald-600" />
                Run Test
              </>
            )}
          </Button>
          <Button
            size="sm"
            variant="default"
            className="h-8 text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-medium gap-1.5 min-w-[76px]"
            onClick={handlePublish}
            disabled={isPublishing}
          >
            {isPublishing ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin text-white" />
                Publishing...
              </>
            ) : (
              "Publish"
            )}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="h-8 text-xs text-muted-foreground gap-1.5 min-w-[72px]"
            onClick={handleValidate}
            disabled={isValidating}
          >
            {isValidating ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Validating...
              </>
            ) : (
              "Validate"
            )}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="h-8 text-xs text-destructive hover:bg-destructive/10 gap-1.5 min-w-[64px]"
            onClick={removePipeline}
            disabled={isDeleting}
          >
            {isDeleting ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin text-destructive" />
                Deleting...
              </>
            ) : (
              "Delete"
            )}
          </Button>
          <Button size="sm" variant="ghost" className="h-8 text-xs text-muted-foreground" onClick={() => logout.mutate()}>
            Logout
          </Button>
        </div>
      </div>

      {/* Main Workspace Body */}
      {/* 1. Canvas View */}
      <div className={activeView === "canvas" ? "flex flex-1 min-h-0 relative" : "hidden"}>
        {/* Left: Palette */}
        <div className="w-64 border-r p-3 space-y-2.5 overflow-auto bg-card/30 shrink-0 flex flex-col">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Components</span>
            <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-md bg-muted text-muted-foreground font-medium">
              {defs.length}
            </span>
          </div>

          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
            <Input
              className="h-8 pl-8 pr-7 text-xs bg-background/50 focus:bg-background"
              placeholder="Search nodes…"
              value={paletteQuery}
              onChange={e => setPaletteQuery(e.target.value)}
            />
            {paletteQuery && (
              <button
                type="button"
                onClick={() => setPaletteQuery("")}
                className="absolute right-2 top-2 p-0.5 rounded text-muted-foreground hover:text-foreground hover:bg-muted"
                title="Clear search"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          <div className="space-y-3 flex-1 overflow-auto">
            {paletteGroups.map(([cat, items]) => (
              <div key={cat} className="space-y-1.5">
                <div className="flex items-center justify-between px-0.5 pt-1">
                  <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {getCategoryIcon(cat)}
                    <span>{cat}</span>
                  </div>
                  <span className="text-[10px] font-mono text-muted-foreground/70">
                    {items.length}
                  </span>
                </div>
                <div className="space-y-1">
                  {items.map(d => (
                    <div
                      key={d.type}
                      draggable
                      onDragStart={e => e.dataTransfer.setData("application/reflow-nodetype", d.type)}
                      title={d.description}
                      className="group relative flex items-center justify-between p-2 rounded-lg border border-border/50 bg-card hover:bg-accent/40 hover:border-foreground/25 hover:shadow-2xs transition-all cursor-grab active:cursor-grabbing"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-6 h-6 rounded bg-muted/60 border border-border/40 flex items-center justify-center text-muted-foreground group-hover:text-foreground group-hover:bg-muted shrink-0 transition-colors">
                          {getNodeIcon(d.type, d.category)}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-foreground truncate">{d.displayName}</div>
                          <div className="text-[10px] font-mono text-muted-foreground truncate">{d.type}</div>
                        </div>
                      </div>
                      <GripVertical className="h-3.5 w-3.5 text-muted-foreground/30 group-hover:text-muted-foreground/70 transition-colors shrink-0" />
                    </div>
                  ))}
                </div>
              </div>
            ))}
            {paletteGroups.length === 0 && (
              <div className="p-4 text-center text-xs text-muted-foreground space-y-1">
                <p>No components match.</p>
                <button
                  type="button"
                  onClick={() => setPaletteQuery("")}
                  className="text-[11px] text-primary hover:underline"
                >
                  Clear search
                </button>
              </div>
            )}
          </div>

          <div className="pt-2 border-t space-y-1 shrink-0">
            <Button
              size="sm"
              variant="outline"
              className="w-full text-xs h-7 text-muted-foreground hover:text-foreground justify-center gap-1.5"
              onClick={autoLayout}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              Auto-layout Canvas
            </Button>
            {selectedEdgeId && (
              <Button
                size="sm"
                variant="outline"
                className="w-full text-destructive hover:bg-destructive/10 text-xs h-7 justify-center gap-1.5"
                onClick={() => {
                  setEdges(es => es.filter(e => e.id !== selectedEdgeId))
                  setSelectedEdgeId(null)
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete Selected Edge
              </Button>
            )}
            <p className="text-[10px] text-center text-muted-foreground/60 pt-0.5">
              Drag components onto canvas
            </p>
          </div>
        </div>

        {/* Center: ReactFlow Canvas */}
        <div className="flex-1 min-w-0 h-full relative" onDrop={onDrop} onDragOver={e => e.preventDefault()}>
          <ReactFlow
            nodes={nodes} edges={edges}
            onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onConnect={onConnect}
            onNodeClick={(_, n) => {
              setSelectedId(n.id)
              setSelectedEdgeId(null)
              const matchingTask = tasks.find(t => t.nodeId === n.id)
              if (matchingTask) {
                setTaskDetailId(matchingTask.id)
                if (matchingTask.status === 3) {
                  setConsoleTab("output")
                }
              }
            }}
            onEdgeClick={(_, e) => { setSelectedEdgeId(e.id); setSelectedId(null) }}
            onPaneClick={() => { setSelectedId(null); setSelectedEdgeId(null) }}
            nodeTypes={nodeTypesMap} fitView>
            <Background />
            <Controls />
            <MiniMap pannable zoomable />
          </ReactFlow>

          {/* Docked Execution Console Drawer */}
          <div className={`absolute bottom-0 left-0 right-0 z-20 border-t bg-card/95 backdrop-blur-sm transition-all duration-200 shadow-xl flex flex-col ${
            consoleOpen ? "h-72" : "h-9"
          }`}>
            {/* Console Header Bar */}
            <div
              className="h-9 px-3 flex items-center justify-between border-b bg-muted/40 cursor-pointer select-none text-xs"
              onClick={() => setConsoleOpen(!consoleOpen)}
            >
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-1.5 font-semibold text-foreground">
                  <Terminal className="h-3.5 w-3.5 text-muted-foreground" />
                  <span>Execution Console</span>
                </div>

                {activeRun && (
                  <div className="flex items-center gap-2 font-mono text-[11px]">
                    <RunStatusBadge status={activeRun.status} className="text-[10px]" />
                    {activeRun.status < 2 ? (
                      <span className="text-blue-600 font-mono font-medium">
                        {Math.max(0, Math.round((now - parseUtcDate(activeRun.startedAt ?? activeRun.createdAt)) / 1000))}s
                      </span>
                    ) : (
                      <span className="text-muted-foreground">v{activeRun.versionNumber}</span>
                    )}
                  </div>
                )}

                {consoleOpen && (
                  <div className="flex items-center gap-1 ml-2" onClick={e => e.stopPropagation()}>
                    <button
                      onClick={() => setConsoleTab("logs")}
                      className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                        consoleTab === "logs" ? "bg-background shadow-xs text-foreground font-semibold" : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      Terminal Logs ({logs.length})
                    </button>
                    <button
                      onClick={() => setConsoleTab("output")}
                      className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                        consoleTab === "output" ? "bg-background shadow-xs text-foreground font-semibold" : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      Output Table {taskDetail ? `(${taskDetail.nodeId})` : ""}
                    </button>
                    <button
                      onClick={() => setConsoleTab("tasks")}
                      className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                        consoleTab === "tasks" ? "bg-background shadow-xs text-foreground font-semibold" : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      Nodes ({tasks.length})
                    </button>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2" onClick={e => e.stopPropagation()}>
                {activeRun && activeRun.status < 2 && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-6 text-[10px] text-destructive hover:bg-destructive/10 gap-1"
                    onClick={() => handleCancelRun(activeRun.id)}
                    disabled={isCancellingRun}
                  >
                    {isCancellingRun && <Loader2 className="h-3 w-3 animate-spin" />}
                    Cancel Run
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-6 w-6 p-0 text-muted-foreground hover:text-foreground"
                  onClick={() => setConsoleOpen(!consoleOpen)}
                  title={consoleOpen ? "Collapse Console" : "Expand Console"}
                >
                  {consoleOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
                </Button>
              </div>
            </div>

            {/* Console Content when Expanded */}
            {consoleOpen && (
              <div className="flex-1 min-h-0 overflow-auto bg-card">
                {consoleTab === "logs" && (
                  <div className="h-full bg-zinc-950 p-3 font-mono text-xs text-zinc-200 overflow-auto space-y-1">
                    {logs.map((l, i) => {
                      const levelColor =
                        l.level === "Error" ? "text-rose-400 font-bold" :
                        l.level === "Warning" ? "text-amber-400 font-bold" : "text-emerald-400"
                      return (
                        <div key={i} className="flex items-start gap-2 leading-relaxed">
                          <span className="text-zinc-500 shrink-0">
                            {l.timestamp ? new Date(parseUtcDate(l.timestamp)).toLocaleTimeString() : "--:--:--"}
                          </span>
                          <span className={`shrink-0 ${levelColor}`}>[{l.level.toUpperCase()}]</span>
                          <span className="break-all">{l.message}</span>
                        </div>
                      )
                    })}
                    {logs.length === 0 && (
                      <p className="text-zinc-500 italic py-4 text-center">
                        {activeRun ? "Streaming execution logs over WebSockets..." : "No logs available. Click 'Run Test' above to execute."}
                      </p>
                    )}
                  </div>
                )}

                {consoleTab === "output" && (
                  <div className="h-full p-3 overflow-auto">
                    {taskDetail && outputPreview ? (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-foreground">
                            Previewing node: <code className="font-mono text-primary">{taskDetail.nodeId}</code>
                          </span>
                          <div className="flex items-center gap-2">
                            <span className="text-muted-foreground font-mono text-[11px] mr-1">
                              Showing {outputPreview.rows.length} of {outputPreview.total} rows
                            </span>
                            {taskDetail.nodeType === "data.output" && artifactStatuses[taskDetail.nodeId] === "uploading" ? (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled
                                className="h-6 px-2 text-[11px] flex items-center gap-1 font-mono text-muted-foreground opacity-60 cursor-not-allowed"
                                title="Uploading…"
                              >
                                <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />
                                <span>Uploading...</span>
                              </Button>
                            ) : (
                              (() => {
                                const fmt = getTaskOutputFormat(taskDetail)
                                return (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-6 px-2 text-[11px] flex items-center gap-1 font-mono hover:bg-muted"
                                    onClick={() => void handleDownloadTaskOutput(taskDetail, fmt)}
                                    title={`Download node output as ${fmt.toUpperCase()}`}
                                  >
                                    <Download className="h-3 w-3 text-primary" />
                                    <span>Download {fmt.toUpperCase()}</span>
                                  </Button>
                                )
                              })()
                            )}
                          </div>
                        </div>
                        <div className="border rounded overflow-auto max-h-52">
                          <table className="text-xs font-mono w-full border-collapse">
                            <thead className="bg-muted/60 sticky top-0">
                              <tr>
                                {outputPreview.cols.map(c => (
                                  <th key={c} className="text-left px-2.5 py-1.5 border-b font-semibold text-foreground">
                                    {c}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {outputPreview.rows.map((r, i) => (
                                <tr key={i} className="odd:bg-muted/15 hover:bg-muted/30 transition-colors">
                                  {outputPreview.cols.map(c => (
                                    <td key={c} className="px-2.5 py-1 border-b text-muted-foreground truncate max-w-xs">
                                      {r[c] ?? "∅"}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    ) : (
                      <div className="h-full flex flex-col items-center justify-center text-xs text-muted-foreground py-8">
                        <Table className="h-8 w-8 text-muted-foreground/40 mb-2" />
                        <p className="font-medium">No node output selected</p>
                        <p className="text-[11px] text-muted-foreground mt-0.5">Click any node on the canvas to inspect its output table rows.</p>
                      </div>
                    )}
                  </div>
                )}

                {consoleTab === "tasks" && (
                  <div className="p-3 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 overflow-auto max-h-60">
                    {tasks.map(t => {
                      const isSelected = t.id === taskDetailId
                      return (
                        <div
                          key={t.id}
                          onClick={() => {
                            setTaskDetailId(t.id)
                            setConsoleTab("output")
                          }}
                          className={`p-2.5 rounded-lg border cursor-pointer transition-all space-y-1 ${
                            isSelected ? "border-primary bg-accent/60" : "bg-card hover:border-border"
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-mono font-medium text-xs text-foreground truncate">{t.nodeId}</span>
                            <TaskStatusBadge status={t.status} className="text-[10px]" />
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-muted-foreground font-mono">
                            <span>{t.nodeType}</span>
                            {t.nodeType === "data.output" && t.status === 3 && runId && (
                              artifactStatuses[t.nodeId] === "uploading" ? (
                                <span className="text-muted-foreground flex items-center gap-1 font-mono text-[11px]">
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                  <span>uploading...</span>
                                </span>
                              ) : (
                                <button
                                  onClick={e => {
                                    e.stopPropagation()
                                    void downloadArtifact(runId, t.nodeId)
                                  }}
                                  className="text-primary hover:underline cursor-pointer flex items-center gap-1 font-mono text-[11px]"
                                >
                                  <Download className="h-3 w-3" />
                                  <span>download</span>
                                </button>
                              )
                            )}
                          </div>
                          {t.error && <p className="text-[10px] text-destructive truncate">{t.error}</p>}
                        </div>
                      )
                    })}
                    {tasks.length === 0 && (
                      <p className="text-xs text-muted-foreground col-span-full py-6 text-center">
                        No tasks executed yet.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right: Selected Node Configuration Inspector */}
        <div className="w-80 border-l overflow-auto bg-card/20 shrink-0">
          {selected ? (
            <div className="p-3.5 space-y-3.5">
              <div className="flex items-start justify-between gap-2 border-b pb-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold truncate">{(selected.data as unknown as FlowNodeData).label}</p>
                  <p className="text-[10px] font-mono text-muted-foreground truncate">node: {selected.id}</p>
                </div>
                <span className="text-[10px] px-2 py-0.5 rounded font-mono font-medium bg-muted text-muted-foreground border border-border/50 shrink-0">
                  {(selected.data as unknown as FlowNodeData).nodeType}
                </span>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-foreground">Table Name (for SQL queries)</label>
                <Input
                  className="font-mono text-xs h-8"
                  placeholder="e.g. orders, age, users"
                  value={nodeIdInput}
                  onChange={e => setNodeIdInput(e.target.value)}
                  onBlur={commitNodeIdChange}
                  onKeyDown={e => { if (e.key === "Enter") commitNodeIdChange() }}
                />
                <p className="text-[10px] text-muted-foreground">
                  Reference this node in SQL as: <code className="bg-muted px-1 py-0.5 rounded font-mono font-semibold">{nodeIdInput.trim() || selected.id}</code>
                </p>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-foreground">Display Label</label>
                <Input
                  className="h-8 text-xs"
                  placeholder="Display name on canvas"
                  value={(selected.data as unknown as FlowNodeData).label}
                  onChange={e => patchSelected({ label: e.target.value })}
                />
              </div>

              <div className="space-y-1 pt-1 border-t">
                <label className="text-xs font-semibold text-foreground">Node Configuration</label>
                <NodeConfigForm
                  nodeType={(selected.data as unknown as FlowNodeData).nodeType}
                  configJson={(selected.data as unknown as FlowNodeData).configJson}
                  onChange={c => patchSelected({ configJson: c })}
                  upstreamNodes={upstreamNodes}
                />
              </div>

              <div className="pt-3 border-t">
                <Button size="sm" variant="ghost" className="w-full text-destructive hover:bg-destructive/10 text-xs h-8"
                  onClick={() => {
                    setNodes(ns => ns.filter(n => n.id !== selectedId))
                    setEdges(es => es.filter(e => e.source !== selectedId && e.target !== selectedId))
                    setSelectedId(null)
                  }}>
                  Delete Node
                </Button>
              </div>
            </div>
          ) : (
            <div className="p-6 text-center text-xs text-muted-foreground space-y-2">
              <p className="font-medium text-foreground">No node selected</p>
              <p>Click any node on the canvas to configure its table name and parameters.</p>
              <p className="pt-2 text-[11px] opacity-75">Drag components from the left palette to add nodes.</p>
            </div>
          )}
        </div>
      </div>

      {/* 2. Runs & Logs View */}
      {activeView === "runs" && (
        <div className="flex-1 flex min-h-0 overflow-hidden bg-background">
          {/* Left Runs List */}
          <div className="w-64 border-r flex flex-col bg-card/30 shrink-0">
            <div className="p-3 border-b flex items-center justify-between">
              <span className="text-xs font-semibold text-foreground uppercase tracking-wide">Run History</span>
              <span className="text-[11px] font-mono text-muted-foreground">{runList.length} total</span>
            </div>
            <div className="flex-1 overflow-auto p-2 space-y-1">
              {runList.map(r => {
                const isSelected = r.id === runId
                return (
                  <button
                    key={r.id}
                    onClick={() => { setRunId(r.id); selectTask(null) }}
                    className={`w-full text-left p-2.5 rounded-lg border transition-all text-xs space-y-1 ${
                      isSelected
                        ? "bg-accent border-primary/50 shadow-2xs"
                        : "hover:bg-muted/40 border-transparent hover:border-border"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold font-mono text-foreground">v{r.versionNumber}</span>
                      <RunStatusBadge status={r.status} className="text-[10px]" />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                      <span className="capitalize">{r.triggerKind}</span>
                      {r.status < 2 ? (
                        <span className="text-blue-600 font-mono">
                          {Math.max(0, Math.round((now - parseUtcDate(r.startedAt ?? r.createdAt)) / 1000))}s
                        </span>
                      ) : (
                        <span>{new Date(parseUtcDate(r.createdAt)).toLocaleTimeString()}</span>
                      )}
                    </div>
                  </button>
                )
              })}
              {runList.length === 0 && (
                <p className="text-xs text-muted-foreground text-center py-8">
                  No runs yet. Click <span className="font-semibold text-foreground">Run Test</span> in the header to run this pipeline.
                </p>
              )}
            </div>
          </div>

          {/* Right Run Details & Console */}
          <div className="flex-1 flex flex-col min-w-0 overflow-auto">
            {activeRun ? (
              <div className="p-4 space-y-4 max-w-5xl w-full">
                {/* Run Header Banner */}
                <div className="flex items-center justify-between p-3 rounded-lg border bg-card">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-semibold">Run v{activeRun.versionNumber}</h3>
                      <RunStatusBadge status={activeRun.status} className="text-xs px-2" />
                      <span className="text-xs text-muted-foreground font-mono">({activeRun.triggerKind} trigger)</span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Started: {new Date(parseUtcDate(activeRun.startedAt ?? activeRun.createdAt)).toLocaleString()}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    {activeRun.status < 2 && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-destructive h-8 text-xs gap-1.5"
                        onClick={() => handleCancelRun(activeRun.id)}
                        disabled={isCancellingRun}
                      >
                        {isCancellingRun ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            Cancelling...
                          </>
                        ) : (
                          "Cancel Run"
                        )}
                      </Button>
                    )}
                  </div>
                </div>

                {activeRun.error && (
                  <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/20 text-destructive text-xs font-mono">
                    {activeRun.error}
                  </div>
                )}

                {/* Tasks Node Cards */}
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Executed Nodes</p>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                    {tasks.map(t => {
                      const isSelected = t.id === taskDetailId
                      return (
                        <div
                          key={t.id}
                          onClick={() => selectTask(t.id)}
                          className={`p-3 rounded-lg border cursor-pointer transition-all space-y-1.5 ${
                            isSelected ? "border-primary bg-accent/60 shadow-xs" : "bg-card hover:border-border"
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-mono font-medium text-xs text-foreground truncate">{t.nodeId}</span>
                            <TaskStatusBadge status={t.status} className="text-[10px]" />
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                            <span className="font-mono text-[10px]">{t.nodeType}</span>
                            <div className="flex items-center gap-1.5">
                              {t.status === 4 && (
                                <button
                                  onClick={(e) => { e.stopPropagation(); retryTaskMutation.mutate(t.id) }}
                                  className="text-primary hover:underline"
                                >
                                  retry
                                </button>
                              )}
                              {t.nodeType === "data.output" && t.status === 3 && runId && (
                                artifactStatuses[t.nodeId] === "uploading" ? (
                                  <span className="text-muted-foreground flex items-center gap-1 font-mono text-[11px]">
                                    <Loader2 className="h-3 w-3 animate-spin" />
                                    <span>uploading...</span>
                                  </span>
                                ) : (
                                  <button
                                    onClick={e => {
                                      e.stopPropagation()
                                      void downloadArtifact(runId, t.nodeId)
                                    }}
                                    className="text-primary hover:underline cursor-pointer flex items-center gap-1 font-mono text-[11px]"
                                  >
                                    <Download className="h-3 w-3" />
                                    <span>download</span>
                                  </button>
                                )
                              )}
                            </div>
                          </div>
                          {t.error && <p className="text-[11px] text-destructive truncate">{t.error}</p>}
                        </div>
                      )
                    })}
                  </div>
                </div>

                {/* Output Preview Table (if task selected) */}
                {taskDetail && (
                  <div className="space-y-3 border rounded-lg bg-card p-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <h4 className="text-xs font-semibold text-foreground">
                          Output Preview: <code className="font-mono text-primary">{taskDetail.nodeId}</code>
                        </h4>
                        {attempts.length > 1 && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground font-mono">
                            {attempts.length} attempts
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        {outputPreview && (
                          <span className="text-[11px] text-muted-foreground font-mono mr-1">
                            Showing {outputPreview.rows.length} of {outputPreview.total} rows
                          </span>
                        )}
                        {taskDetail.nodeType === "data.output" && artifactStatuses[taskDetail.nodeId] === "uploading" ? (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled
                            className="h-6 px-2 text-[11px] flex items-center gap-1 font-mono text-muted-foreground opacity-60 cursor-not-allowed"
                            title="Uploading…"
                          >
                            <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />
                            <span>Uploading...</span>
                          </Button>
                        ) : (
                          (() => {
                            const fmt = getTaskOutputFormat(taskDetail)
                            return (
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-6 px-2 text-[11px] flex items-center gap-1 font-mono hover:bg-muted"
                                onClick={() => void handleDownloadTaskOutput(taskDetail, fmt)}
                                title={`Download as ${fmt.toUpperCase()}`}
                              >
                                <Download className="h-3 w-3 text-primary" />
                                <span>Download {fmt.toUpperCase()}</span>
                              </Button>
                            )
                          })()
                        )}
                      </div>
                    </div>

                    {attempts.length > 1 && (
                      <div className="border rounded p-2 bg-muted/20 space-y-1">
                        <p className="text-[10px] font-semibold text-muted-foreground uppercase">Retry History</p>
                        <div className="flex flex-wrap gap-2">
                          {attempts.map(a => (
                            <span key={a.attemptNumber} className="text-[11px] font-mono px-2 py-0.5 rounded border bg-card flex items-center gap-1.5">
                              <span>#{a.attemptNumber}</span>
                              <TaskStatusBadge status={a.status} className="text-[10px] py-0" />
                              {a.error && <span className="text-destructive truncate max-w-xs">({a.error})</span>}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                    {outputPreview ? (
                      <div className="overflow-auto max-h-60 border rounded">
                        <table className="text-xs font-mono w-full border-collapse">
                          <thead className="bg-muted/60 sticky top-0">
                            <tr>
                              {outputPreview.cols.map(c => (
                                <th key={c} className="text-left px-2.5 py-1.5 border-b font-semibold text-foreground">
                                  {c}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {outputPreview.rows.map((r, i) => (
                              <tr key={i} className="odd:bg-muted/15 hover:bg-muted/30 transition-colors">
                                {outputPreview.cols.map(c => (
                                  <td key={c} className="px-2.5 py-1 border-b text-muted-foreground truncate max-w-xs">
                                    {r[c] ?? "∅"}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <p className="text-xs text-muted-foreground py-2">No output rows for this task.</p>
                    )}
                  </div>
                )}

                {/* Console Log Terminal */}
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Live Execution Logs</p>
                  <div className="rounded-lg border bg-zinc-950 p-3 font-mono text-xs text-zinc-200 max-h-56 overflow-auto space-y-1">
                    {logs.map((l, i) => {
                      const levelColor =
                        l.level === "Error" ? "text-rose-400 font-bold" :
                        l.level === "Warning" ? "text-amber-400 font-bold" : "text-emerald-400"
                      return (
                        <div key={i} className="flex items-start gap-2 leading-relaxed">
                          <span className="text-zinc-500 shrink-0">
                            {l.timestamp ? new Date(parseUtcDate(l.timestamp)).toLocaleTimeString() : "--:--:--"}
                          </span>
                          <span className={`shrink-0 ${levelColor}`}>[{l.level.toUpperCase()}]</span>
                          <span className="break-all">{l.message}</span>
                        </div>
                      )
                    })}
                    {logs.length === 0 && <p className="text-zinc-500 italic">Waiting for log output...</p>}
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex-1 flex items-center justify-center text-xs text-muted-foreground">
                Select a run from the left history to view its timeline and logs.
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3. Triggers & Schedules View */}
      {activeView === "triggers" && (
        <div className="flex-1 overflow-auto p-6 max-w-5xl mx-auto w-full space-y-6">
          <div className="flex items-start justify-between">
            <div>
              <h2 className="text-base font-semibold text-foreground">Triggers & Schedules</h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Configure automated cron schedules and external webhook endpoints to execute this pipeline.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="outline" className="h-8 text-xs gap-1" onClick={() => setScheduleDialogOpen(true)}>
                + Add Schedule
              </Button>
              <Button size="sm" variant="outline" className="h-8 text-xs gap-1" onClick={() => setWebhookDialogOpen(true)}>
                + Add Webhook
              </Button>
            </div>
          </div>

          {/* Schedules Section */}
          <div className="space-y-3">
            <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Recurring Schedules</h3>
            <div className="border rounded-lg bg-card overflow-hidden">
              <table className="w-full text-xs">
                <thead className="bg-muted/40 border-b text-muted-foreground">
                  <tr>
                    <th className="text-left px-3 py-2 w-16">Active</th>
                    <th className="text-left px-3 py-2">Name</th>
                    <th className="text-left px-3 py-2">Schedule</th>
                    <th className="text-left px-3 py-2">Timezone</th>
                    <th className="text-left px-3 py-2">Concurrency</th>
                    <th className="text-right px-3 py-2 w-20">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {triggerList.filter(t => t.kind === 0).map(t => (
                    <tr key={t.id} className="hover:bg-muted/20 transition-colors">
                      <td className="px-3 py-2.5">
                        <button
                          onClick={() => toggleTriggerMutation.mutate(t)}
                          className={`w-4 h-4 rounded border flex items-center justify-center transition-colors ${
                            t.isEnabled ? "bg-emerald-600 border-emerald-600 text-white" : "border-muted-foreground/40 bg-transparent"
                          }`}
                          title={t.isEnabled ? "Enabled (click to pause)" : "Paused (click to activate)"}
                        >
                          {t.isEnabled && <Check className="h-2.5 w-2.5 text-white" />}
                        </button>
                      </td>
                      <td className="px-3 py-2.5 font-medium text-foreground">{t.name}</td>
                      <td className="px-3 py-2.5 text-foreground font-medium">
                        {t.cron ? cronToHuman(t.cron, t.timezone) : "--"}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[11px] text-muted-foreground">{t.timezone || "UTC"}</td>
                      <td className="px-3 py-2.5 text-[11px] text-muted-foreground">
                        {t.overlap === 0 ? "Skip if active" : "Queue next"}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <button
                          className="text-muted-foreground hover:text-destructive text-xs px-1.5 py-0.5 rounded"
                          onClick={() => removeTriggerMutation.mutate(t.id)}
                          title="Delete schedule"
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                  {triggerList.filter(t => t.kind === 0).length === 0 && (
                    <tr>
                      <td colSpan={6} className="text-center py-6 text-muted-foreground">
                        No automated schedules created yet. Click <strong>+ Add Schedule</strong> to set one up.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Webhooks Section */}
          <div className="space-y-3">
            <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Inbound Webhooks</h3>
            <div className="border rounded-lg bg-card overflow-hidden">
              <table className="w-full text-xs">
                <thead className="bg-muted/40 border-b text-muted-foreground">
                  <tr>
                    <th className="text-left px-3 py-2">Webhook Name</th>
                    <th className="text-left px-3 py-2">Endpoint URL</th>
                    <th className="text-right px-3 py-2 w-32">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {triggerList.filter(t => t.kind === 1).map(t => (
                    <tr key={t.id} className="hover:bg-muted/20 transition-colors">
                      <td className="px-3 py-2.5 font-medium text-foreground">{t.name}</td>
                      <td className="px-3 py-2.5 font-mono text-[11px] text-muted-foreground">
                        {((import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') || window.location.origin)}/api/v1/hooks/••••••••
                      </td>
                      <td className="px-3 py-2.5 text-right space-x-2">
                        <button
                          className="text-primary hover:underline text-xs"
                          onClick={async () => {
                            try {
                              const r = await triggers.regenerateWebhook(pipelineId, t.id)
                              const origin = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') || window.location.origin
                              navigator.clipboard.writeText(`${origin}/api/v1/hooks/${r.token}`)
                              say("New Webhook URL copied to clipboard!")
                            } catch (e) { fail(e) }
                          }}
                        >
                          Copy URL
                        </button>
                        <button
                          className="text-muted-foreground hover:text-destructive text-xs"
                          onClick={() => removeTriggerMutation.mutate(t.id)}
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                  {triggerList.filter(t => t.kind === 1).length === 0 && (
                    <tr>
                      <td colSpan={3} className="text-center py-6 text-muted-foreground">
                        No webhooks generated yet. Click <strong>+ Add Webhook</strong> to create an endpoint.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 4. Versions View */}
      {activeView === "versions" && (
        <div className="flex-1 overflow-auto p-6 max-w-4xl mx-auto w-full space-y-4">
          <div>
            <h2 className="text-base font-semibold text-foreground">Published Versions</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Each published version is an immutable snapshot used for scheduled runs and execution.
            </p>
          </div>

          <div className="border rounded-lg bg-card overflow-hidden">
            <div className="divide-y">
              {versionList.map(v => {
                const isSelected = versionNumber === v.versionNumber
                return (
                  <div key={v.versionNumber} className="p-3 hover:bg-muted/20 transition-colors space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-semibold text-xs text-foreground bg-primary/10 text-primary px-2 py-0.5 rounded">
                          v{v.versionNumber}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          Published: {new Date(parseUtcDate(v.publishedAt)).toLocaleString()}
                        </span>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs"
                        onClick={() => setVersionNumber(prev => prev === v.versionNumber ? null : v.versionNumber)}
                      >
                        {isSelected ? "Hide Snapshot" : "Inspect Snapshot"}
                      </Button>
                    </div>

                    {isSelected && versionDetail?.versionNumber === v.versionNumber && (
                      <pre className="text-[11px] font-mono bg-muted/50 rounded-lg p-3 max-h-64 overflow-auto border">
                        {JSON.stringify(JSON.parse(versionDetail.definition), null, 2)}
                      </pre>
                    )}
                  </div>
                )
              })}
              {versionList.length === 0 && (
                <p className="text-xs text-muted-foreground text-center py-8">
                  No published versions yet. Click <strong>Publish</strong> in the top header to create version 1.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      <ScheduleDialog
        isOpen={scheduleDialogOpen}
        onClose={() => setScheduleDialogOpen(false)}
        onSave={async (sched) => {
          await triggers.createSchedule(pipelineId, sched)
          say("Schedule created successfully")
          await queryClient.invalidateQueries({ queryKey: queryKeys.triggers(pipelineId) })
        }}
      />

      <WebhookDialog
        isOpen={webhookDialogOpen}
        onClose={() => setWebhookDialogOpen(false)}
        onCreate={async (wName) => {
          const res = await triggers.createWebhook(pipelineId, { name: wName })
          await queryClient.invalidateQueries({ queryKey: queryKeys.triggers(pipelineId) })
          return res
        }}
      />

      <EditorAiDialog
        isOpen={aiDialogOpen}
        onClose={() => setAiDialogOpen(false)}
        existingNodesCount={nodes.length}
        defs={defs}
        onApply={handleApplyAiDraft}
      />
    </div>
  )
}
