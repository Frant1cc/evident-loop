<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import {
  PhCopy,
  PhDownloadSimple,
  PhEye,
  PhLightbulb,
  PhPencilSimple,
  PhPlus,
  PhTrash,
  PhUploadSimple
} from '@phosphor-icons/vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { listResearchTools, type ResearchToolInfo } from '../api/research';
import {
  createUserSkill,
  deleteUserSkill,
  exportSkillMarkdown,
  forkSkill,
  importSkillMarkdown,
  listManagedSkills,
  setUserSkillEnabled,
  updateUserSkill,
  type ManagedResearchSkill
} from '../api/skills';

defineOptions({ name: 'SkillManagementView' });

const MAX_INSTRUCTIONS_LENGTH = 4000;

const skills = ref<ManagedResearchSkill[]>([]);
const builtInTools = ref<ResearchToolInfo[]>([]);
const loading = ref(true);
const busyId = ref<string | null>(null);
const banner = ref<{ kind: 'success' | 'error'; text: string } | null>(null);

// Editor dialog state
const editorOpen = ref(false);
const editingSkillId = ref<string | null>(null);
const saving = ref(false);
const formError = ref('');
const form = ref({
  id: '',
  label: '',
  description: '',
  instructions: '',
  recommendedTools: [] as string[],
  requiredTools: [] as string[],
  enabled: true
});

// Preview dialog state (for official read-only skills)
const previewSkill = ref<ManagedResearchSkill | null>(null);
const previewOpen = computed({
  get: () => previewSkill.value !== null,
  set: (value: boolean) => {
    if (!value) previewSkill.value = null;
  }
});

// Import SKILL.md dialog state
const importOpen = ref(false);
const importMarkdown = ref('');
const importError = ref('');
const importing = ref(false);
const importFileInput = ref<HTMLInputElement | null>(null);

// Delete confirm dialog state
const pendingDelete = ref<ManagedResearchSkill | null>(null);
const deleteOpen = computed({
  get: () => pendingDelete.value !== null,
  set: (value: boolean) => {
    if (!value) pendingDelete.value = null;
  }
});

const officialSkills = computed(() => skills.value.filter((skill) => skill.source === 'official'));
const userSkills = computed(() => skills.value.filter((skill) => skill.source === 'user'));
const toolLabelMap = computed(() =>
  new Map(builtInTools.value.map((tool) => [tool.name, tool.label]))
);
const instructionsLength = computed(() => form.value.instructions.trim().length);

function toolDisplayName(name: string) {
  return toolLabelMap.value.get(name) ?? name;
}

function showBanner(kind: 'success' | 'error', text: string) {
  banner.value = { kind, text };
}

async function loadData() {
  loading.value = true;
  try {
    const [skillsResult, toolsResult] = await Promise.all([
      listManagedSkills(),
      listResearchTools()
    ]);
    skills.value = skillsResult.skills;
    builtInTools.value = toolsResult.tools.filter((tool) => (tool.source ?? 'builtin') !== 'mcp');
  } catch (error) {
    showBanner('error', error instanceof Error ? error.message : '加载技能列表失败');
  } finally {
    loading.value = false;
  }
}

function openCreateDialog() {
  editingSkillId.value = null;
  formError.value = '';
  form.value = {
    id: '',
    label: '',
    description: '',
    instructions: '',
    recommendedTools: [],
    requiredTools: [],
    enabled: true
  };
  editorOpen.value = true;
}

function openEditDialog(skill: ManagedResearchSkill) {
  editingSkillId.value = skill.id;
  formError.value = '';
  form.value = {
    id: skill.id,
    label: skill.label,
    description: skill.description,
    instructions: skill.instructions,
    recommendedTools: [...skill.recommendedTools],
    requiredTools: [...skill.requiredTools],
    enabled: skill.enabled
  };
  editorOpen.value = true;
}

function getToolBindingMode(toolName: string): 'none' | 'recommended' | 'required' {
  if (form.value.requiredTools.includes(toolName)) return 'required';
  if (form.value.recommendedTools.includes(toolName)) return 'recommended';
  return 'none';
}

function setToolBindingMode(toolName: string, mode: 'none' | 'recommended' | 'required') {
  const recommended = new Set(form.value.recommendedTools);
  const required = new Set(form.value.requiredTools);
  if (mode === 'none') {
    recommended.delete(toolName);
    required.delete(toolName);
  } else if (mode === 'recommended') {
    recommended.add(toolName);
    required.delete(toolName);
  } else {
    recommended.add(toolName);
    required.add(toolName);
  }
  form.value.recommendedTools = [...recommended];
  form.value.requiredTools = [...required];
}

async function handleSaveSkill() {
  formError.value = '';
  saving.value = true;
  try {
    if (editingSkillId.value) {
      const { skill } = await updateUserSkill(editingSkillId.value, {
        label: form.value.label,
        description: form.value.description,
        instructions: form.value.instructions,
        recommendedTools: form.value.recommendedTools,
        requiredTools: form.value.requiredTools,
        enabled: form.value.enabled
      });
      showBanner('success', `已保存技能“${skill.label}”（当前版本 v${skill.version}）`);
    } else {
      const { skill } = await createUserSkill({
        id: form.value.id.trim() || undefined,
        label: form.value.label,
        description: form.value.description,
        instructions: form.value.instructions,
        recommendedTools: form.value.recommendedTools,
        requiredTools: form.value.requiredTools,
        enabled: form.value.enabled
      });
      showBanner('success', `已创建自定义技能“${skill.label}”`);
    }
    editorOpen.value = false;
    await loadData();
  } catch (error) {
    formError.value = error instanceof Error ? error.message : '保存技能失败';
  } finally {
    saving.value = false;
  }
}

async function handleToggleEnabled(skill: ManagedResearchSkill, enabled: boolean) {
  busyId.value = skill.id;
  try {
    const { skill: updated } = await setUserSkillEnabled(skill.id, enabled);
    skills.value = skills.value.map((item) => (item.id === updated.id ? updated : item));
    showBanner('success', enabled ? `已启用技能“${updated.label}”` : `已停用技能“${updated.label}”`);
  } catch (error) {
    showBanner('error', error instanceof Error ? error.message : '更新技能状态失败');
  } finally {
    busyId.value = null;
  }
}

async function handleFork(skill: ManagedResearchSkill) {
  busyId.value = skill.id;
  try {
    const { skill: forked } = await forkSkill(skill.id);
    previewSkill.value = null;
    await loadData();
    showBanner('success', `已复制为自定义技能“${forked.label}”，可直接编辑`);
    openEditDialog(forked);
  } catch (error) {
    showBanner('error', error instanceof Error ? error.message : '复制技能失败');
  } finally {
    busyId.value = null;
  }
}

async function handleConfirmDelete() {
  const target = pendingDelete.value;
  if (!target) return;
  busyId.value = target.id;
  try {
    await deleteUserSkill(target.id);
    pendingDelete.value = null;
    await loadData();
    showBanner('success', `已删除自定义技能“${target.label}”（历史研究记录仍保留当时快照）`);
  } catch (error) {
    showBanner('error', error instanceof Error ? error.message : '删除技能失败');
  } finally {
    busyId.value = null;
  }
}

async function handleExport(skill: ManagedResearchSkill) {
  busyId.value = skill.id;
  try {
    const { filename, content } = await exportSkillMarkdown(skill.id);
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showBanner('success', `已导出 ${filename}`);
  } catch (error) {
    showBanner('error', error instanceof Error ? error.message : '导出技能失败');
  } finally {
    busyId.value = null;
  }
}

function openImportDialog() {
  importMarkdown.value = '';
  importError.value = '';
  importOpen.value = true;
}

async function handleImportFileChange(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  importMarkdown.value = await file.text();
  importError.value = '';
  input.value = '';
}

async function handleImportSubmit() {
  importError.value = '';
  importing.value = true;
  try {
    const { skill } = await importSkillMarkdown(importMarkdown.value);
    importOpen.value = false;
    await loadData();
    showBanner('success', `已导入自定义技能“${skill.label}”（ID: ${skill.id}）`);
  } catch (error) {
    importError.value = error instanceof Error ? error.message : '导入 SKILL.md 失败';
  } finally {
    importing.value = false;
  }
}

onMounted(() => {
  void loadData();
});
</script>

<template>
  <section class="min-w-0" aria-label="研究技能管理">
    <div class="mx-auto grid w-full max-w-6xl gap-7">
      <header class="flex flex-col justify-between gap-5 border-b border-border pb-6 sm:flex-row sm:items-end">
        <div class="max-w-2xl">
          <p class="m-0 flex items-center gap-2 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
            <PhLightbulb :size="13" weight="bold" aria-hidden="true" />
            Research skills
          </p>
          <h2 class="m-0 mt-1.5 text-2xl font-semibold tracking-[-0.035em] text-foreground">研究技能</h2>
          <p class="m-0 mt-1.5 text-sm leading-6 text-muted-foreground">
            自定义声明式研究方法与输出结构，绑定内置研究工具。每次编辑会自动保留不可变版本快照，确保历史研究任务可恢复、可审计。
          </p>
        </div>
        <div class="flex shrink-0 flex-wrap items-center gap-2">
          <Button variant="outline" @click="openImportDialog">
            <PhUploadSimple :size="15" weight="bold" aria-hidden="true" />
            导入 SKILL.md
          </Button>
          <Button @click="openCreateDialog">
            <PhPlus :size="15" weight="bold" aria-hidden="true" />
            新建技能
          </Button>
        </div>
      </header>

      <div
        v-if="banner"
        class="flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm"
        :class="banner.kind === 'error'
          ? 'border-destructive/30 bg-destructive/10 text-destructive'
          : 'border-primary/25 bg-primary/5 text-foreground'"
      >
        <span>{{ banner.text }}</span>
        <button type="button" class="text-xs text-muted-foreground hover:text-foreground" @click="banner = null">关闭</button>
      </div>

      <!-- User custom skills -->
      <section class="overflow-hidden rounded-xl border border-border bg-card" aria-labelledby="user-skills-title">
        <div class="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
          <div>
            <h3 id="user-skills-title" class="m-0 text-sm font-semibold">自定义技能</h3>
            <p class="m-0 mt-1 text-xs text-muted-foreground">启用后会出现在研究工作台输入框的“技能”菜单中，仅支持绑定内置研究工具。</p>
          </div>
          <Badge variant="secondary" class="font-mono tabular-nums">{{ userSkills.length }} 个自定义</Badge>
        </div>

        <div v-if="loading" class="px-5 py-8 text-sm text-muted-foreground">正在加载技能列表…</div>

        <div v-else-if="!userSkills.length" class="flex flex-col items-start gap-3 px-5 py-8">
          <p class="m-0 text-sm font-medium text-foreground">还没有自定义研究技能</p>
          <p class="m-0 max-w-xl text-xs leading-5 text-muted-foreground">
            你可以直接新建一个技能、导入现有 <code class="rounded bg-muted px-1 py-0.5 font-mono">SKILL.md</code>，或者从下方的内置官方技能复制修改。
          </p>
          <div class="mt-1 flex flex-wrap gap-2">
            <Button size="sm" @click="openCreateDialog">
              <PhPlus :size="14" weight="bold" aria-hidden="true" />
              新建第一个技能
            </Button>
            <Button size="sm" variant="outline" @click="openImportDialog">
              <PhUploadSimple :size="14" weight="bold" aria-hidden="true" />
              导入 SKILL.md
            </Button>
          </div>
        </div>

        <div v-else class="divide-y divide-border">
          <article
            v-for="skill in userSkills"
            :key="skill.id"
            class="flex flex-col gap-4 px-5 py-4 transition-colors hover:bg-muted/25 lg:flex-row lg:items-start lg:justify-between"
          >
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2">
                <h4 class="m-0 text-sm font-semibold text-foreground">{{ skill.label }}</h4>
                <Badge variant="outline" class="font-mono text-[11px]">{{ skill.id }}</Badge>
                <Badge variant="secondary" class="font-mono text-[11px]">v{{ skill.version }}</Badge>
                <span v-if="skill.versionCount > 1" class="text-[11px] text-muted-foreground">共 {{ skill.versionCount }} 个历史版本</span>
              </div>
              <p class="m-0 mt-1.5 text-sm leading-5 text-muted-foreground">{{ skill.description }}</p>

              <div v-if="skill.recommendedTools.length" class="mt-2.5 flex flex-wrap items-center gap-1.5">
                <span class="text-[11px] text-muted-foreground">绑定工具：</span>
                <Badge
                  v-for="tool in skill.recommendedTools"
                  :key="tool"
                  :variant="skill.requiredTools.includes(tool) ? 'default' : 'secondary'"
                  class="text-[11px]"
                >
                  {{ toolDisplayName(tool) }}{{ skill.requiredTools.includes(tool) ? ' · 必需' : ' · 推荐' }}
                </Badge>
              </div>
            </div>

            <div class="flex shrink-0 flex-wrap items-center gap-2">
              <div class="mr-1 flex items-center gap-2">
                <span class="text-xs text-muted-foreground">{{ skill.enabled ? '已启用' : '已停用' }}</span>
                <Switch
                  :model-value="skill.enabled"
                  :disabled="busyId === skill.id"
                  :aria-label="`启用技能 ${skill.label}`"
                  @update:model-value="handleToggleEnabled(skill, $event)"
                />
              </div>
              <Button size="sm" variant="outline" :disabled="busyId === skill.id" @click="openEditDialog(skill)">
                <PhPencilSimple :size="14" weight="bold" aria-hidden="true" />
                编辑
              </Button>
              <Button size="sm" variant="ghost" :disabled="busyId === skill.id" title="复制" @click="handleFork(skill)">
                <PhCopy :size="14" weight="bold" aria-hidden="true" />
              </Button>
              <Button size="sm" variant="ghost" :disabled="busyId === skill.id" title="导出 SKILL.md" @click="handleExport(skill)">
                <PhDownloadSimple :size="14" weight="bold" aria-hidden="true" />
              </Button>
              <Button
                size="sm"
                variant="ghost"
                class="text-destructive hover:text-destructive"
                :disabled="busyId === skill.id"
                title="删除"
                @click="pendingDelete = skill"
              >
                <PhTrash :size="14" weight="bold" aria-hidden="true" />
              </Button>
            </div>
          </article>
        </div>
      </section>

      <!-- Official built-in skills -->
      <section class="overflow-hidden rounded-xl border border-border bg-card" aria-labelledby="official-skills-title">
        <div class="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
          <div>
            <h3 id="official-skills-title" class="m-0 text-sm font-semibold">内置官方技能</h3>
            <p class="m-0 mt-1 text-xs text-muted-foreground">随应用发布的受信任研究方法模板。内置技能不可直接修改，可复制为自定义技能后按需调整。</p>
          </div>
          <Badge variant="secondary" class="font-mono tabular-nums">{{ officialSkills.length }} 个内置</Badge>
        </div>

        <div class="divide-y divide-border">
          <article
            v-for="skill in officialSkills"
            :key="skill.id"
            class="flex flex-col gap-4 px-5 py-4 lg:flex-row lg:items-start lg:justify-between"
          >
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-2">
                <h4 class="m-0 text-sm font-semibold text-foreground">{{ skill.label }}</h4>
                <Badge variant="secondary" class="text-[11px]">官方</Badge>
                <Badge variant="outline" class="font-mono text-[11px]">{{ skill.id }}@{{ skill.version }}</Badge>
              </div>
              <p class="m-0 mt-1.5 text-sm leading-5 text-muted-foreground">{{ skill.description }}</p>

              <div v-if="skill.recommendedTools.length" class="mt-2.5 flex flex-wrap items-center gap-1.5">
                <span class="text-[11px] text-muted-foreground">绑定工具：</span>
                <Badge
                  v-for="tool in skill.recommendedTools"
                  :key="tool"
                  :variant="skill.requiredTools.includes(tool) ? 'default' : 'secondary'"
                  class="text-[11px]"
                >
                  {{ toolDisplayName(tool) }}{{ skill.requiredTools.includes(tool) ? ' · 必需' : ' · 推荐' }}
                </Badge>
              </div>
            </div>

            <div class="flex shrink-0 flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" @click="previewSkill = skill">
                <PhEye :size="14" weight="bold" aria-hidden="true" />
                查看指令
              </Button>
              <Button size="sm" variant="outline" :disabled="busyId === skill.id" @click="handleFork(skill)">
                <PhCopy :size="14" weight="bold" aria-hidden="true" />
                复制为自定义
              </Button>
              <Button size="sm" variant="ghost" :disabled="busyId === skill.id" title="导出 SKILL.md" @click="handleExport(skill)">
                <PhDownloadSimple :size="14" weight="bold" aria-hidden="true" />
              </Button>
            </div>
          </article>
        </div>
      </section>
    </div>

    <!-- Create / Edit dialog -->
    <Dialog v-model:open="editorOpen">
      <DialogContent class="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{{ editingSkillId ? '编辑自定义技能' : '新建自定义技能' }}</DialogTitle>
          <DialogDescription>
            自定义技能作为研究方法偏好追加到系统指令中，不能覆盖基础证据与引用约束。
          </DialogDescription>
        </DialogHeader>

        <form class="grid gap-4 py-2" @submit.prevent="handleSaveSkill">
          <div v-if="formError" class="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {{ formError }}
          </div>

          <div class="grid gap-4 sm:grid-cols-2">
            <label class="grid gap-1.5 text-sm">
              <span class="font-medium text-foreground">技能名称 <span class="text-destructive">*</span></span>
              <input
                v-model="form.label"
                type="text"
                maxlength="60"
                required
                placeholder="例如：竞品深度拆解"
                class="h-9 rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </label>

            <label class="grid gap-1.5 text-sm">
              <span class="font-medium text-foreground">技能 ID{{ editingSkillId ? '（只读）' : '（可选）' }}</span>
              <input
                v-model="form.id"
                type="text"
                :disabled="Boolean(editingSkillId)"
                placeholder="留空自动生成，如 competitor-analysis"
                class="h-9 rounded-md border border-input bg-background px-3 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60"
              />
            </label>
          </div>

          <label class="grid gap-1.5 text-sm">
            <span class="font-medium text-foreground">简介 <span class="text-destructive">*</span></span>
            <input
              v-model="form.description"
              type="text"
              maxlength="240"
              required
              placeholder="一句话说明该技能适用的研究场景与输出重点"
              class="h-9 rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </label>

          <div class="grid gap-2">
            <div>
              <span class="text-sm font-medium text-foreground">绑定内置研究工具</span>
              <p class="m-0 mt-0.5 text-xs text-muted-foreground">“必需”工具会在研究输入框选择此技能时自动勾选并锁定；“推荐”仅作为提示。</p>
            </div>
            <div class="grid gap-2 rounded-lg border border-border bg-muted/20 p-3">
              <div
                v-for="tool in builtInTools"
                :key="tool.name"
                class="flex flex-wrap items-center justify-between gap-2 rounded-md bg-background px-3 py-2 text-xs"
              >
                <div class="min-w-0 flex-1">
                  <span class="font-medium text-foreground">{{ tool.label }}</span>
                  <span class="ml-2 font-mono text-[11px] text-muted-foreground">{{ tool.name }}</span>
                </div>
                <div class="flex shrink-0 items-center gap-1">
                  <button
                    v-for="mode in (['none', 'recommended', 'required'] as const)"
                    :key="mode"
                    type="button"
                    class="rounded px-2 py-1 text-[11px] font-medium transition-colors"
                    :class="getToolBindingMode(tool.name) === mode
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted text-muted-foreground hover:text-foreground'"
                    @click="setToolBindingMode(tool.name, mode)"
                  >
                    {{ mode === 'none' ? '不绑定' : mode === 'recommended' ? '推荐' : '必需' }}
                  </button>
                </div>
              </div>
              <p v-if="!builtInTools.length" class="m-0 text-xs text-muted-foreground">暂无可绑定的内置研究工具。</p>
            </div>
          </div>

          <label class="grid gap-1.5 text-sm">
            <div class="flex items-center justify-between">
              <span class="font-medium text-foreground">技能指令（Instructions） <span class="text-destructive">*</span></span>
              <span
                class="font-mono text-[11px]"
                :class="instructionsLength > MAX_INSTRUCTIONS_LENGTH ? 'text-destructive' : 'text-muted-foreground'"
              >
                {{ instructionsLength }} / {{ MAX_INSTRUCTIONS_LENGTH }}
              </span>
            </div>
            <Textarea
              v-model="form.instructions"
              rows="8"
              required
              placeholder="描述研究步骤、分析维度、证据要求和最终输出结构…"
              class="font-mono text-xs leading-6"
            />
          </label>

          <DialogFooter class="gap-2 pt-2">
            <Button type="button" variant="outline" @click="editorOpen = false">取消</Button>
            <Button type="submit" :disabled="saving || instructionsLength > MAX_INSTRUCTIONS_LENGTH">
              {{ saving ? '保存中…' : editingSkillId ? '保存新版本' : '创建技能' }}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>

    <!-- Preview official skill dialog -->
    <Dialog v-model:open="previewOpen">
      <DialogContent v-if="previewSkill" class="max-h-[85vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle class="flex items-center gap-2">
            {{ previewSkill.label }}
            <Badge variant="secondary" class="font-mono text-[11px]">{{ previewSkill.id }}@{{ previewSkill.version }}</Badge>
          </DialogTitle>
          <DialogDescription>{{ previewSkill.description }}</DialogDescription>
        </DialogHeader>
        <div class="grid gap-3 py-2">
          <div class="rounded-lg border border-border bg-muted/30 p-3.5">
            <p class="m-0 mb-2 text-xs font-medium text-muted-foreground">指令内容（只读）</p>
            <pre class="m-0 whitespace-pre-wrap break-words font-mono text-xs leading-6 text-foreground">{{ previewSkill.instructions }}</pre>
          </div>
        </div>
        <DialogFooter class="gap-2">
          <Button variant="outline" @click="previewSkill = null">关闭</Button>
          <Button @click="handleFork(previewSkill)">
            <PhCopy :size="14" weight="bold" aria-hidden="true" />
            复制为自定义技能
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <!-- Import SKILL.md dialog -->
    <Dialog v-model:open="importOpen">
      <DialogContent class="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>导入 SKILL.md</DialogTitle>
          <DialogDescription>
            上传或粘贴带 YAML Frontmatter 的 <code class="font-mono">SKILL.md</code>，导入后将作为自定义技能保存。
          </DialogDescription>
        </DialogHeader>

        <div class="grid gap-3 py-2">
          <div v-if="importError" class="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {{ importError }}
          </div>

          <div class="flex items-center justify-between gap-2">
            <span class="text-xs text-muted-foreground">支持字段：id / name / label / description / recommendedTools / requiredTools</span>
            <input ref="importFileInput" type="file" accept=".md,.markdown,.txt" class="sr-only" @change="handleImportFileChange" />
            <Button type="button" size="sm" variant="outline" @click="importFileInput?.click()">
              <PhUploadSimple :size="14" weight="bold" aria-hidden="true" />
              选择本地 .md 文件
            </Button>
          </div>

          <Textarea
            v-model="importMarkdown"
            rows="12"
            class="font-mono text-xs leading-6"
            placeholder="---
id: competitor-analysis
label: 竞品深度拆解
description: 从定位、架构与商业模式系统比较竞品
recommendedTools:
  - search_knowledge
  - retrieve_web_evidence
requiredTools:
  - retrieve_web_evidence
---

先明确竞品列表与目标用户群，再逐项核验一手资料……"
          />
        </div>

        <DialogFooter class="gap-2">
          <Button type="button" variant="outline" @click="importOpen = false">取消</Button>
          <Button type="button" :disabled="importing || !importMarkdown.trim()" @click="handleImportSubmit">
            {{ importing ? '导入中…' : '确认导入' }}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <!-- Delete confirmation dialog -->
    <Dialog v-model:open="deleteOpen">
      <DialogContent v-if="pendingDelete" class="max-w-md">
        <DialogHeader>
          <DialogTitle>删除自定义技能？</DialogTitle>
          <DialogDescription>
            删除“{{ pendingDelete.label }}”后，它将不再出现在研究工作台的技能菜单中；已执行过的历史研究记录仍会保留当时的版本快照。
          </DialogDescription>
        </DialogHeader>
        <DialogFooter class="gap-2">
          <Button variant="outline" @click="pendingDelete = null">取消</Button>
          <Button variant="destructive" :disabled="busyId === pendingDelete.id" @click="handleConfirmDelete">
            确认删除
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </section>
</template>
