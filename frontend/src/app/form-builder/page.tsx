'use client';

import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
} from 'react';
import { useSearchParams } from 'next/navigation';
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  Controls,
  MiniMap,
  addEdge,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Connection,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  ArrowLeft,
  Eye,
  Workflow,
  LayoutGrid,
  Save,
  Rocket,
  ExternalLink,
  Sparkles,
  Check,
  X,
  Undo2,
  Redo2,
  History,
  QrCode,
  RotateCcw,
} from 'lucide-react';
import { toast } from 'sonner';
import AppShell from '@/components/AppShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import FormSetupStep, { type SetupWizardResult } from '@/components/builder/FormSetupStep';
import FlowFieldSidebar from '@/components/builder/FlowFieldSidebar';
import NodeInspector from '@/components/builder/NodeInspector';
import FormLivePreview from '@/components/builder/FormLivePreview';
import ShareEmbedModal from '@/components/builder/ShareEmbedModal';
import { FLOW_NODE_TYPES } from '@/components/builder/FlowNodes';
import { useAuth } from '@/context/AuthContext';
import {
  fetchFormDetail,
  fetchFormVersionsList,
  publishFormRecord,
  refineFormWithAi,
  restoreFormVersionRecord,
  saveOrUpdateForm,
  type AiRefineResult,
} from '@/lib/api';
import {
  HERO_PRESETS,
  createField,
  getStarterFieldsByPurpose,
} from '@/lib/formSchema';
import {
  END_NODE_ID,
  HERO_NODE_ID,
  autoArrangeFlow,
  buildInitialFlow,
  getOrderedQuestionNodes,
  makeFlowEdge,
  validateFormGraph,
  type BuilderEdge,
  type BuilderNode,
} from '@/lib/flowLayout';
import type {
  EdgeCondition,
  FieldType,
  FormAccessConfig,
  FormConfig,
  FormField,
  FormVersionRecord,
  SavedFormRecord,
} from '@/types/forms';

interface FlowBuilderStudioProps {
  existingRecord: SavedFormRecord | null;
  initialConfig: SetupWizardResult;
  onBackToSetup: (latest: FormConfig) => void;
}

function FlowBuilderStudio({
  existingRecord,
  initialConfig,
  onBackToSetup,
}: FlowBuilderStudioProps) {
  const { screenToFlowPosition, fitView } = useReactFlow();
  const { tenant, user } = useAuth();

  const [savedRecord, setSavedRecord] = useState<SavedFormRecord | null>(existingRecord);
  const [formConfig, setFormConfig] = useState<FormConfig>(initialConfig);
  const [visibility, setVisibility] = useState<'public' | 'private'>(
    existingRecord?.visibility || 'public'
  );
  const [accessConfig, setAccessConfig] = useState<FormAccessConfig>(
    existingRecord?.access_config || { mode: 'key', accessKey: '' }
  );
  const [viewMode, setViewMode] = useState<'canvas' | 'preview'>('canvas');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(HERO_NODE_ID);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [askAiOpen, setAskAiOpen] = useState(false);
  const [askAiInstruction, setAskAiInstruction] = useState('');
  const [askAiLoading, setAskAiLoading] = useState(false);
  const [pendingAiPatch, setPendingAiPatch] = useState<AiRefineResult | null>(null);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [versions, setVersions] = useState<FormVersionRecord[]>([]);
  const [shareOpen, setShareOpen] = useState(false);
  const [autosaveStatus, setAutosaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [historyMeta, setHistoryMeta] = useState({ canUndo: false, canRedo: false });
  const historyRef = useRef<{
    past: Array<{ nodes: BuilderNode[]; edges: BuilderEdge[]; config: FormConfig }>;
    future: Array<{ nodes: BuilderNode[]; edges: BuilderEdge[]; config: FormConfig }>;
  }>({ past: [], future: [] });
  const didMountAutosaveRef = useRef(false);

  const schemaNodesToBuilderNodes = useCallback(
    (schemaNodes: SavedFormRecord['schema']['nodes'], cfg: FormConfig): BuilderNode[] => {
      let stepCounter = 1;
      return schemaNodes.map((n) => {
        if (n.type === 'heroNode') {
          return {
            id: n.id,
            type: 'heroNode',
            position: n.position,
            deletable: false,
            data: { ...cfg },
          };
        }
        if (n.type === 'endNode') {
          return {
            id: n.id,
            type: 'endNode',
            position: n.position,
            deletable: false,
            data: { submitLabel: cfg.submitLabel },
          };
        }
        const existingData = n.data as { field?: FormField; stepNumber?: number } & Partial<FormField>;
        const normalizedField: FormField = existingData.field || {
          id: n.id,
          key: existingData.key || n.id,
          type: n.type as FieldType,
          label: existingData.label || 'Question',
          helpText: existingData.helpText || '',
          placeholder: existingData.placeholder || '',
          required: Boolean(existingData.required),
          step: typeof existingData.step === 'number' ? existingData.step : 1,
          options: Array.isArray(existingData.options) ? existingData.options : [],
          validation: existingData.validation || {},
        };
        return {
          id: n.id,
          type: 'questionNode',
          position: n.position,
          data: { field: normalizedField, stepNumber: existingData.stepNumber || stepCounter++ },
        };
      });
    },
    []
  );

  const initialGraph = useMemo(() => {
    if (existingRecord?.schema?.nodes?.length) {
      const loadedNodes = schemaNodesToBuilderNodes(existingRecord.schema.nodes, initialConfig);
      const loadedEdges: BuilderEdge[] = existingRecord.schema.edges.map((e) =>
        makeFlowEdge(e.source, e.target, e.condition ?? null)
      );
      return { nodes: loadedNodes, edges: loadedEdges };
    }

    const starterFields = initialConfig.autoFillStarter
      ? getStarterFieldsByPurpose(initialConfig.purpose)
      : [];
    return buildInitialFlow(initialConfig, starterFields);
  }, [existingRecord, initialConfig, schemaNodesToBuilderNodes]);

  const [nodes, setNodes, onNodesChange] = useNodesState<BuilderNode>(initialGraph.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<BuilderEdge>(initialGraph.edges);

  const pushHistory = useCallback(() => {
    historyRef.current.past = [
      ...historyRef.current.past.slice(-39),
      { nodes, edges, config: formConfig },
    ];
    historyRef.current.future = [];
    setHistoryMeta({ canUndo: historyRef.current.past.length > 0, canRedo: false });
  }, [nodes, edges, formConfig]);

  const handleUndo = useCallback(() => {
    const prev = historyRef.current.past.pop();
    if (!prev) return;
    historyRef.current.future.push({ nodes, edges, config: formConfig });
    setNodes(prev.nodes);
    setEdges(prev.edges);
    setFormConfig(prev.config);
    setHistoryMeta({
      canUndo: historyRef.current.past.length > 0,
      canRedo: historyRef.current.future.length > 0,
    });
  }, [nodes, edges, formConfig, setNodes, setEdges]);

  const handleRedo = useCallback(() => {
    const next = historyRef.current.future.pop();
    if (!next) return;
    historyRef.current.past.push({ nodes, edges, config: formConfig });
    setNodes(next.nodes);
    setEdges(next.edges);
    setFormConfig(next.config);
    setHistoryMeta({
      canUndo: historyRef.current.past.length > 0,
      canRedo: historyRef.current.future.length > 0,
    });
  }, [nodes, edges, formConfig, setNodes, setEdges]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z') return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      e.preventDefault();
      if (e.shiftKey) handleRedo();
      else handleUndo();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo]);

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) || null,
    [nodes, selectedNodeId]
  );

  const selectedEdge = useMemo(
    () => edges.find((e) => e.id === selectedEdgeId) || null,
    [edges, selectedEdgeId]
  );

  const orderedFields = useMemo(
    () => getOrderedQuestionNodes(nodes).map((n) => n.data.field),
    [nodes]
  );

  const onConnect = useCallback(
    (connection: Connection) => {
      if (!connection.source || !connection.target) return;
      pushHistory();
      const edge = {
        ...makeFlowEdge(connection.source, connection.target),
        ...connection,
      };
      setEdges((eds) => {
        if (eds.some((existing) => existing.id === edge.id)) return eds;
        return addEdge(edge, eds);
      });
    },
    [pushHistory, setEdges]
  );

  function handleUpdateConfig(patch: Partial<FormConfig>) {
    pushHistory();
    const nextConfig: FormConfig = { ...formConfig, ...patch };
    setFormConfig(nextConfig);
    setNodes((nds) =>
      nds.map((node) => {
        if (node.id === HERO_NODE_ID) {
          return { ...node, data: { ...node.data, ...nextConfig } };
        }
        if (node.id === END_NODE_ID && patch.submitLabel !== undefined) {
          return { ...node, data: { ...node.data, submitLabel: patch.submitLabel } };
        }
        return node;
      })
    );
  }

  function handleAddField(
    fieldType: FieldType,
    dropPosition: { x: number; y: number } | null = null
  ) {
    pushHistory();
    const newField = createField(fieldType);
    const questions = getOrderedQuestionNodes(nodes);
    const nextStep = questions.length + 1;
    const endNode = nodes.find((n) => n.id === END_NODE_ID);
    const lastQuestion = questions[questions.length - 1];
    const fallbackPos = {
      x: 240,
      y: (lastQuestion?.position.y ?? 40) + 165,
    };

    const newNode: BuilderNode = {
      id: newField.id,
      type: 'questionNode',
      position: dropPosition || fallbackPos,
      data: { field: newField, stepNumber: nextStep },
    };

    if (!dropPosition) {
      const arranged = autoArrangeFlow(
        [
          ...nodes.filter((n) => n.id !== END_NODE_ID),
          newNode,
          ...(endNode ? [endNode] : []),
        ],
        edges
      );
      setNodes(arranged.nodes);
      setEdges(arranged.edges);
    } else {
      const prevTailId = lastQuestion?.id || HERO_NODE_ID;
      setNodes((prevNodes) => [...prevNodes, newNode]);
      setEdges((prevEdges) => {
        const filtered = prevEdges.filter(
          (e) =>
            !(e.source === prevTailId && e.target === END_NODE_ID) &&
            e.id !== `e_${prevTailId}_${newNode.id}` &&
            e.id !== `e_${newNode.id}_${END_NODE_ID}`
        );
        return [
          ...filtered,
          makeFlowEdge(prevTailId, newNode.id),
          makeFlowEdge(newNode.id, END_NODE_ID),
        ];
      });
    }

    setSelectedEdgeId(null);
    setSelectedNodeId(newField.id);
    toast.success('Question node added.');
  }

  function handleUpdateField(nodeId: string, patch: Partial<FormField>) {
    pushHistory();
    setNodes((nds) =>
      nds.map((node) => {
        if (node.id !== nodeId || node.type !== 'questionNode') return node;
        const data = node.data as { field: FormField; stepNumber: number };
        return {
          ...node,
          data: { ...data, field: { ...data.field, ...patch } },
        };
      })
    );
  }

  function handleUpdateEdgeCondition(edgeId: string, condition: EdgeCondition | null) {
    pushHistory();
    setEdges((eds) =>
      eds.map((edge) =>
        edge.id === edgeId ? makeFlowEdge(edge.source, edge.target, condition) : edge
      )
    );
  }

  function handleDeleteEdge(edgeId: string) {
    pushHistory();
    setEdges((eds) => eds.filter((edge) => edge.id !== edgeId));
    setSelectedEdgeId(null);
    toast.success('Edge removed.');
  }

  function handleMoveField(nodeId: string, direction: -1 | 1) {
    const questions = getOrderedQuestionNodes(nodes);
    const idx = questions.findIndex((n) => n.id === nodeId);
    const swapIdx = idx + direction;
    if (idx === -1 || swapIdx < 0 || swapIdx >= questions.length) return;
    pushHistory();

    const currentY = questions[idx].position.y;
    const targetY = questions[swapIdx].position.y;

    const swappedNodes = nodes.map((node) => {
      if (node.id === questions[idx].id) {
        return { ...node, position: { ...node.position, y: targetY } };
      }
      if (node.id === questions[swapIdx].id) {
        return { ...node, position: { ...node.position, y: currentY } };
      }
      return node;
    });

    const arranged = autoArrangeFlow(swappedNodes, edges);
    setNodes(arranged.nodes);
    setEdges(arranged.edges);
  }

  function handleDuplicateField(nodeId: string) {
    const sourceNode = nodes.find((n) => n.id === nodeId);
    if (!sourceNode || sourceNode.type !== 'questionNode') return;
    pushHistory();

    const orig = (sourceNode.data as { field: FormField }).field;
    const copy = createField(orig.type, {
      label: `${orig.label} (Copy)`,
      placeholder: orig.placeholder,
      helpText: orig.helpText,
      required: orig.required,
      step: orig.step,
      options: orig.options,
      validation: orig.validation,
    });

    const newNode: BuilderNode = {
      id: copy.id,
      type: 'questionNode',
      position: { x: sourceNode.position.x, y: sourceNode.position.y + 80 },
      data: { field: copy, stepNumber: orderedFields.length + 1 },
    };

    const arranged = autoArrangeFlow([...nodes, newNode], edges);
    setNodes(arranged.nodes);
    setEdges(arranged.edges);
    setSelectedEdgeId(null);
    setSelectedNodeId(copy.id);
    toast.success('Field duplicated.');
  }

  function handleDeleteField(nodeId: string) {
    if (nodeId === HERO_NODE_ID || nodeId === END_NODE_ID) return;
    pushHistory();
    const remaining = nodes.filter((n) => n.id !== nodeId);
    const arranged = autoArrangeFlow(remaining, edges);
    setNodes(arranged.nodes);
    setEdges(arranged.edges);
    setSelectedNodeId(null);
    toast.success('Field removed.');
  }

  function handleAutoLayout() {
    pushHistory();
    const arranged = autoArrangeFlow(nodes, edges);
    setNodes(arranged.nodes);
    setEdges(arranged.edges);
    requestAnimationFrame(() => fitView({ padding: 0.2, duration: 250 }));
    toast.success('Flow aligned.');
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    const fieldType = event.dataTransfer.getData('application/reactflow') as FieldType;
    if (!fieldType) return;

    const position = screenToFlowPosition({
      x: event.clientX,
      y: event.clientY,
    });

    handleAddField(fieldType, position);
  }

  function buildRecordPayload(statusOverride?: SavedFormRecord['status']): SavedFormRecord {
    const now = new Date().toISOString();
    const id = savedRecord?.id || `form_${Date.now()}`;
    const slug =
      savedRecord?.slug ||
      `${formConfig.name
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || 'form'}-${id.slice(-4)}`;

    return {
      id,
      name: formConfig.name.trim(),
      title: formConfig.title.trim() || formConfig.name.trim(),
      description: formConfig.description,
      hero_bg_url: formConfig.heroBgUrl,
      page_bg_url: formConfig.pageBgUrl,
      slug,
      status: statusOverride || savedRecord?.status || 'draft',
      visibility,
      access_config: accessConfig,
      current_version_id: savedRecord?.current_version_id || `ver_${Date.now()}`,
      version_no: savedRecord?.version_no || 1,
      entry_count: savedRecord?.entry_count || 0,
      owner_name: savedRecord?.owner_name || user?.name || 'Owner',
      updated_at: now,
      schema: {
        schemaVersion: 1,
        nodes: nodes.map((n) => {
          if (n.type === 'questionNode') {
            const q = n.data as { field: FormField; stepNumber: number };
            return {
              id: n.id,
              type: q.field.type,
              position: n.position,
              data: {
                key: q.field.key,
                label: q.field.label,
                helpText: q.field.helpText,
                placeholder: q.field.placeholder,
                required: q.field.required,
                step: q.field.step,
                options: q.field.options,
                validation: q.field.validation,
                field: q.field,
                stepNumber: q.stepNumber,
              },
            };
          }
          return {
            id: n.id,
            type: n.type || 'questionNode',
            position: n.position,
            data: n.data,
          };
        }),
        edges: edges.map((e) => ({
          id: e.id,
          source: e.source,
          target: e.target,
          condition: e.data?.condition ?? null,
        })),
        pages: [],
        settings: {
          submitLabel: formConfig.submitLabel,
          showProgress: true,
          heroPreset: formConfig.heroPreset,
          captchaEnabled: Boolean(formConfig.captchaEnabled),
          captchaProvider: formConfig.captchaProvider || 'turnstile',
          captchaSiteKey: formConfig.captchaSiteKey || '',
          openAt: formConfig.openAt || null,
          closeAt: formConfig.closeAt || null,
          responseLimit: formConfig.responseLimit ?? null,
          onePerEmail: Boolean(formConfig.onePerEmail),
          closedMessage: formConfig.closedMessage || '',
          successMessage: formConfig.successMessage || '',
          redirectUrl: formConfig.redirectUrl || '',
        },
      },
    };
  }

  // Server/Draft Autosave (debounced 1.8s after edits)
  useEffect(() => {
    if (!didMountAutosaveRef.current) {
      didMountAutosaveRef.current = true;
      return;
    }
    if (!savedRecord || !formConfig.name.trim()) return;

    setAutosaveStatus('saving');
    const timer = setTimeout(async () => {
      try {
        const updated = await saveOrUpdateForm(buildRecordPayload(), true, tenant?.slug);
        setSavedRecord(updated);
        setAutosaveStatus('saved');
      } catch {
        setAutosaveStatus('idle');
      }
    }, 1800);

    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodes, edges, formConfig, visibility, accessConfig]);

  async function handleOpenVersions() {
    setVersionsOpen((prev) => !prev);
    if (!savedRecord?.id) return;
    const list = await fetchFormVersionsList(savedRecord.id, tenant?.slug);
    setVersions(list);
  }

  async function handleRestoreVersion(versionId: string) {
    if (!savedRecord?.id) return;
    const restored = await restoreFormVersionRecord(savedRecord.id, versionId, tenant?.slug);
    if (!restored) {
      toast.error('Could not restore version.');
      return;
    }
    pushHistory();
    const rebuiltNodes = schemaNodesToBuilderNodes(restored.schema.nodes, formConfig);
    const rebuiltEdges = restored.schema.edges.map((e) =>
      makeFlowEdge(e.source, e.target, e.condition ?? null)
    );
    setNodes(rebuiltNodes);
    setEdges(rebuiltEdges);
    setVersionsOpen(false);
    toast.success(`Restored version v${restored.versionNo} as editable draft.`);
  }

  async function handleSaveDraft() {
    if (!formConfig.name.trim()) {
      toast.error('Form name cannot be empty.');
      return;
    }
    const payload = buildRecordPayload();
    const next = await saveOrUpdateForm(payload, Boolean(savedRecord), tenant?.slug);
    setSavedRecord(next);
    toast.success(`Saved "${next.name}" draft.`);
  }

  async function handlePublish() {
    if (!formConfig.name.trim()) {
      toast.error('Please add a form name before publishing.');
      return;
    }
    const graphCheck = validateFormGraph(nodes, edges);
    if (!graphCheck.valid) {
      toast.error(graphCheck.error || 'Flow validation failed.');
      return;
    }
    if (visibility === 'private' && accessConfig.mode === 'key' && !accessConfig.accessKey?.trim()) {
      toast.error('Set an access key on the Hero node for private key-gated forms.');
      return;
    }

    const payload = buildRecordPayload('published');
    const saved = await saveOrUpdateForm(payload, Boolean(savedRecord), tenant?.slug);
    const published = await publishFormRecord(saved, tenant?.slug);
    setSavedRecord(published);

    const url = `${window.location.origin}/f/${published.slug}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    toast.success(`Published! Public link copied: /f/${published.slug}`);
  }

  async function handleAskAiRefine() {
    if (askAiInstruction.trim().length < 3) {
      toast.error('Enter an instruction for AI.');
      return;
    }

    setAskAiLoading(true);
    try {
      const payload = buildRecordPayload();
      const targetId = savedRecord?.id || payload.id;
      const result = await refineFormWithAi(
        targetId,
        askAiInstruction.trim(),
        payload.schema,
        tenant?.slug
      );
      setPendingAiPatch(result);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not generate patch.');
    } finally {
      setAskAiLoading(false);
    }
  }

  function handleAcceptAiPatch() {
    if (!pendingAiPatch) return;
    pushHistory();
    const nextConfig: FormConfig = {
      ...formConfig,
      title: pendingAiPatch.titlePatch || formConfig.title,
      description: pendingAiPatch.descriptionPatch ?? formConfig.description,
      submitLabel:
        pendingAiPatch.nextSchema.settings?.submitLabel || formConfig.submitLabel,
    };
    setFormConfig(nextConfig);
    const rebuiltNodes = schemaNodesToBuilderNodes(pendingAiPatch.nextSchema.nodes, nextConfig);
    const rebuiltEdges = pendingAiPatch.nextSchema.edges.map((e) =>
      makeFlowEdge(e.source, e.target, e.condition ?? null)
    );
    setNodes(rebuiltNodes);
    setEdges(rebuiltEdges);
    setPendingAiPatch(null);
    setAskAiInstruction('');
    setAskAiOpen(false);
    toast.success('AI patch applied to canvas.');
    setTimeout(() => fitView({ padding: 0.2, duration: 250 }), 60);
  }

  return (
    <div className="flex h-[calc(100vh-3.5rem)] flex-col bg-background">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-2 sm:px-6">
        <div className="flex items-center gap-3 min-w-0">
          {!existingRecord && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onBackToSetup(formConfig)}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Setup</span>
            </Button>
          )}

          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{formConfig.name || 'Untitled Form'}</p>
            <p className="text-[11px] text-muted-foreground">
              {orderedFields.length} nodes · {savedRecord?.status || 'unsaved'}
              {autosaveStatus === 'saving'
                ? ' · Autosaving...'
                : autosaveStatus === 'saved'
                ? ' · Autosaved'
                : ''}
            </p>
          </div>
        </div>

        <Tabs
          value={viewMode}
          onValueChange={(v) => setViewMode(v as 'canvas' | 'preview')}
        >
          <TabsList>
            <TabsTrigger value="canvas">
              <Workflow className="h-3.5 w-3.5" />
              <span>Flow Canvas</span>
            </TabsTrigger>
            <TabsTrigger value="preview">
              <Eye className="h-3.5 w-3.5" />
              <span>Live Preview</span>
            </TabsTrigger>
          </TabsList>
        </Tabs>

        <div className="flex items-center gap-1.5 flex-wrap">
          <Button
            type="button"
            variant="outline"
            size="icon"
            title="Undo (Ctrl+Z)"
            disabled={!historyMeta.canUndo}
            onClick={handleUndo}
            className="h-8 w-8"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            title="Redo (Ctrl+Shift+Z)"
            disabled={!historyMeta.canRedo}
            onClick={handleRedo}
            className="h-8 w-8"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </Button>

          {savedRecord && (
            <Button
              type="button"
              variant={versionsOpen ? 'secondary' : 'outline'}
              size="sm"
              onClick={handleOpenVersions}
            >
              <History className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Versions</span>
            </Button>
          )}

          {savedRecord && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShareOpen(true)}
            >
              <QrCode className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Share</span>
            </Button>
          )}

          <Button
            type="button"
            variant={askAiOpen ? 'secondary' : 'outline'}
            size="sm"
            onClick={() => setAskAiOpen((v) => !v)}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Ask AI</span>
          </Button>

          {viewMode === 'canvas' && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleAutoLayout}
              className="hidden sm:inline-flex"
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span>Auto Layout</span>
            </Button>
          )}

          {savedRecord?.status === 'published' && (
            <Button asChild type="button" variant="outline" size="sm">
              <a href={`/f/${savedRecord.slug}`} target="_blank" rel="noreferrer">
                <ExternalLink className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Open Live</span>
              </a>
            </Button>
          )}

          <Button type="button" variant="outline" size="sm" onClick={handleSaveDraft}>
            <Save className="h-3.5 w-3.5" />
            <span>Save Draft</span>
          </Button>

          <Button type="button" size="sm" onClick={handlePublish}>
            <Rocket className="h-3.5 w-3.5" />
            <span>Publish</span>
          </Button>
        </div>
      </div>

      {askAiOpen && (
        <div className="border-b bg-muted/30 px-4 py-3 sm:px-6 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={askAiInstruction}
              onChange={(e) => setAskAiInstruction(e.target.value)}
              placeholder='Ask AI to refine (e.g. "Add a field for blood group" or "Make phone optional")'
              className="flex-1 min-w-[240px] bg-background text-xs"
            />
            <Button
              type="button"
              size="sm"
              disabled={askAiLoading}
              onClick={handleAskAiRefine}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{askAiLoading ? 'Thinking...' : 'Suggest Patch'}</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setAskAiOpen(false);
                setPendingAiPatch(null);
              }}
            >
              <X className="h-3.5 w-3.5" />
            </Button>
          </div>

          {pendingAiPatch && (
            <div className="rounded-md border bg-background p-3 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium">{pendingAiPatch.summary}</p>
                <div className="flex items-center gap-1.5">
                  <Button type="button" size="sm" variant="outline" onClick={() => setPendingAiPatch(null)}>
                    Discard
                  </Button>
                  <Button type="button" size="sm" onClick={handleAcceptAiPatch}>
                    <Check className="h-3.5 w-3.5" />
                    <span>Accept Patch</span>
                  </Button>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {pendingAiPatch.changes.map((c, idx) => (
                  <Badge key={`${c.key}_${idx}`} variant="outline" className="font-mono text-[11px]">
                    {c.op.toUpperCase()}: {c.label} ({c.detail})
                  </Badge>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {versionsOpen && (
        <div className="border-b bg-muted/20 px-4 py-3 sm:px-6 space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold">Version History</p>
            <Button type="button" variant="ghost" size="icon" onClick={() => setVersionsOpen(false)}>
              <X className="h-3.5 w-3.5" />
            </Button>
          </div>
          {versions.length === 0 ? (
            <p className="text-xs text-muted-foreground">No saved versions yet. Publish a version first.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {versions.map((v) => (
                <div key={v.id} className="flex items-center gap-2 rounded-md border bg-background px-3 py-1.5 text-xs">
                  <span className="font-mono font-medium">v{v.version_no}</span>
                  <Badge variant={v.is_published ? 'default' : 'secondary'} className="text-[10px]">
                    {v.is_published ? 'Published' : 'Draft'}
                  </Badge>
                  <span className="text-muted-foreground text-[11px]">
                    {new Date(v.created_at).toLocaleDateString()}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-6 px-2 text-[11px]"
                    onClick={() => handleRestoreVersion(v.id)}
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>Restore</span>
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <ShareEmbedModal
        open={shareOpen}
        slug={savedRecord?.slug || ''}
        formName={formConfig.name}
        onClose={() => setShareOpen(false)}
      />

      {viewMode === 'preview' ? (
        <div className="flex-1 overflow-y-auto p-4 sm:p-8 bg-muted/30">
          <div className="mx-auto max-w-3xl">
            <FormLivePreview config={formConfig} fields={orderedFields} edges={edges} />
          </div>
        </div>
      ) : (
        <div className="flex flex-1 flex-col lg:flex-row min-h-0">
          <FlowFieldSidebar onAddField={(type) => handleAddField(type)} />

          <div className="relative flex-1 min-h-[420px] bg-muted/20">
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={FLOW_NODE_TYPES}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={onConnect}
              onDrop={handleDrop}
              onDragOver={handleDragOver}
              onNodeClick={(_, node) => {
                setSelectedEdgeId(null);
                setSelectedNodeId(node.id);
              }}
              onEdgeClick={(_, edge) => {
                setSelectedNodeId(null);
                setSelectedEdgeId(edge.id);
              }}
              onPaneClick={() => {
                setSelectedNodeId(null);
                setSelectedEdgeId(null);
              }}
              fitView
              fitViewOptions={{ padding: 0.22 }}
            >
              <Background gap={20} size={1} color="#d4d4d8" />
              <Controls className="!rounded-md !border !bg-background !shadow-xs" />
              <MiniMap
                pannable
                zoomable
                className="hidden md:block !rounded-md !border !bg-background !shadow-xs"
                nodeColor={(n) =>
                  n.id === HERO_NODE_ID || n.id === END_NODE_ID ? '#18181b' : '#a1a1aa'
                }
              />
            </ReactFlow>
          </div>

          <NodeInspector
            selectedNode={selectedNode}
            selectedEdge={selectedEdge}
            allFields={orderedFields}
            formConfig={formConfig}
            visibility={visibility}
            accessConfig={accessConfig}
            onUpdateVisibility={(vis, access) => {
              setVisibility(vis);
              setAccessConfig(access);
            }}
            onUpdateConfig={handleUpdateConfig}
            onUpdateField={handleUpdateField}
            onUpdateEdgeCondition={handleUpdateEdgeCondition}
            onDeleteEdge={handleDeleteEdge}
            onMoveField={handleMoveField}
            onDuplicateField={handleDuplicateField}
            onDeleteField={handleDeleteField}
            onCloseMobile={() => {
              setSelectedNodeId(null);
              setSelectedEdgeId(null);
            }}
          />
        </div>
      )}
    </div>
  );
}

function FormBuilderInner() {
  const searchParams = useSearchParams();
  const editId = searchParams.get('id');
  const { tenant } = useAuth();

  const [loadingEdit, setLoadingEdit] = useState(Boolean(editId));
  const [loadedRecord, setLoadedRecord] = useState<SavedFormRecord | null>(null);
  const [step, setStep] = useState<'setup' | 'builder'>(editId ? 'builder' : 'setup');
  const [setupConfig, setSetupConfig] = useState<SetupWizardResult>({
    name: '',
    title: '',
    purpose: 'event',
    description: '',
    heroBgUrl: '',
    pageBgUrl: '',
    heroPreset: HERO_PRESETS[0].id,
    submitLabel: 'Submit',
    autoFillStarter: true,
  });

  useEffect(() => {
    if (!editId) return;
    let active = true;
    fetchFormDetail(editId, tenant?.slug).then((record) => {
      if (!active) return;
      if (record) {
        setLoadedRecord(record);
        setSetupConfig({
          name: record.name,
          title: record.title,
          description: record.description,
          heroBgUrl: record.hero_bg_url || '',
          pageBgUrl: record.page_bg_url || '',
          heroPreset: record.schema?.settings?.heroPreset || HERO_PRESETS[0].id,
          purpose: 'custom',
          submitLabel: record.schema?.settings?.submitLabel || 'Submit',
          captchaEnabled: Boolean(record.schema?.settings?.captchaEnabled),
          captchaProvider: record.schema?.settings?.captchaProvider || 'turnstile',
          captchaSiteKey: record.schema?.settings?.captchaSiteKey || '',
          openAt: record.schema?.settings?.openAt || null,
          closeAt: record.schema?.settings?.closeAt || null,
          responseLimit: record.schema?.settings?.responseLimit ?? null,
          onePerEmail: Boolean(record.schema?.settings?.onePerEmail),
          closedMessage: record.schema?.settings?.closedMessage || '',
          successMessage: record.schema?.settings?.successMessage || '',
          redirectUrl: record.schema?.settings?.redirectUrl || '',
          autoFillStarter: false,
        });
        setStep('builder');
      } else {
        toast.error('Form not found.');
        setStep('setup');
      }
      setLoadingEdit(false);
    });
    return () => {
      active = false;
    };
  }, [editId, tenant?.slug]);

  function handleSetupComplete(config: SetupWizardResult) {
    setSetupConfig(config);
    setStep('builder');
    toast.success('Flow editor ready.');
  }

  function handleBackToSetup(latestConfig: FormConfig) {
    setSetupConfig((prev) => ({ ...prev, ...latestConfig, autoFillStarter: false }));
    setStep('setup');
  }

  if (loadingEdit) {
    return (
      <div className="flex h-[calc(100vh-3.5rem)] items-center justify-center text-sm text-muted-foreground">
        Loading form...
      </div>
    );
  }

  return step === 'setup' ? (
    <FormSetupStep initialConfig={setupConfig} onComplete={handleSetupComplete} />
  ) : (
    <ReactFlowProvider>
      <FlowBuilderStudio
        existingRecord={loadedRecord}
        initialConfig={setupConfig}
        onBackToSetup={handleBackToSetup}
      />
    </ReactFlowProvider>
  );
}

export default function FormBuilderPage() {
  return (
    <AppShell title="Form Builder" fullBleed>
      <Suspense
        fallback={
          <div className="flex h-[calc(100vh-3.5rem)] items-center justify-center text-sm text-muted-foreground">
            Loading editor...
          </div>
        }
      >
        <FormBuilderInner />
      </Suspense>
    </AppShell>
  );
}
