<script setup lang="ts">
import {
    Alert,
    Button,
    confirm,
    ConfirmDialog,
    Dialog,
    DialogContent,
    DialogTrigger,
    Field,
    IconButton,
    Input,
} from '@wirecore/wirelayer-vue';
import { computed, nextTick, ref, watch } from 'vue';
import { PRESETS } from '../../core/presets';
import { route } from '../../core/route';
import { DEFAULTS } from '../../core/settings';
import { cleanName, TemplateError } from '../../core/templates';
import { t } from '../../i18n';
import { useSettings } from '../../store/settings';
import { useTemplates } from '../../store/templates';
import { describe } from '../describe';
import { Bookmark, Down, Download, Trash, Upload } from '../icons';
import LostPictures from '../LostPictures.vue';

const { presetId } = useSettings();
const { own, title, load, save, choose, remove, exportCurrent, importFile } = useTemplates();

const builtIn = computed(() =>
    PRESETS.map(({ id, patch }) => ({
        id: id as string,
        name: t(`template.${id}`),
        hint: t(`template.${id}Hint`),
        grid: { ...DEFAULTS, ...patch },
    }))
);
const groups = computed(() => [
    { key: 'built-in', own: false, rows: builtIn.value },
    {
        key: 'own',
        own: true,
        rows: own.value.map((one) => ({ id: one.id, name: one.name, hint: describe(one), grid: one.settings })),
    },
]);

const open = ref(false);
// It would stay on top of a page that the back button of the browser opens. A question on top of it closes, too: as a no.
watch(route, () => (open.value = false));
const name = ref('');
const nameMissing = ref(false);
/** Start of the keys of the texts */
const error = ref('');
const status = ref('');
const busy = ref<'save' | 'import' | 'export' | 'remove' | null>(null);
/** For everything that has to wait. What can have the focus then gets `aria-disabled`, which does not take it away. */
const locked = computed(() => (busy.value ? true : undefined));
watch(open, (now) => {
    if (!now) return;
    name.value = error.value = status.value = '';
    nameMissing.value = false;
    void load();
});
watch(name, () => (nameMissing.value = false));

/** One after another; `done` is the key of what is announced with the name that `job` gives back */
async function run(kind: NonNullable<typeof busy.value>, done: string, job: () => Promise<string | undefined>) {
    if (busy.value) return;
    busy.value = kind;
    error.value = status.value = '';
    try {
        const result = await job();
        if (result !== undefined) status.value = t(done, { name: result });
    } catch (reason) {
        const code = reason instanceof TemplateError ? reason.code : kind === 'remove' ? 'remove' : 'store';
        error.value = `template.error.${code}`;
    } finally {
        busy.value = null;
    }
}

function saveCurrent() {
    if (busy.value) return;
    const wanted = cleanName(name.value);
    nameMissing.value = !wanted;
    if (!wanted) return;
    void run('save', 'template.saved', async () => {
        const saved = await save(wanted);
        name.value = '';
        return saved;
    });
}

const content = ref<HTMLElement>();
/** None if the dialog was closed in the meantime */
const rows = () => [...(content.value?.querySelectorAll<HTMLElement>('[data-row]') ?? [])];
/** The focused button disappears with its template: the one that takes its place gets the focus, or the last one */
async function removeOne(id: string, label: string) {
    if (busy.value) return;
    const sure = await confirm({
        title: t('template.deleteAsk', { name: label }),
        confirmLabel: t('template.deleteConfirm'),
        cancelLabel: t('batch.cancel'),
        status: 'danger',
    });
    if (!sure) return;
    const at = rows().findIndex((row) => row.dataset.row === id);
    void run('remove', 'template.deleted', async () => {
        await remove(id);
        await nextTick();
        const left = rows();
        left[Math.min(at, left.length - 1)]?.focus();
        return label;
    });
}
const focusName = () => content.value?.querySelector('input')?.focus();
function dismiss() {
    error.value = '';
    focusName();
}
const field = ref<HTMLElement>();
</script>

<template>
    <Dialog v-model:open="open">
        <div ref="field" class="flex flex-col gap-1.5">
            <span id="template-label" class="text-[13px] font-medium">{{ t('editor.template') }}</span>
            <DialogTrigger>
                <button
                    type="button"
                    aria-labelledby="template-label template-title"
                    class="flex h-11 w-full cursor-pointer items-center gap-2 rounded-lg border border-line-strong bg-bg px-3 text-[15px] hover:border-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fg"
                >
                    <Bookmark class="text-muted" />
                    <span id="template-title" class="min-w-0 flex-1 truncate text-start" dir="auto">{{ title }}</span>
                    <Down class="text-muted" />
                </button>
            </DialogTrigger>
        </div>
        <LostPictures @dismiss="field?.querySelector('button')?.focus()" />
        <DialogContent
            :title="t('template.title')"
            title-position="header"
            :classes="{ header: 'border-b-0 pt-4 pb-0 ps-6 pe-4', title: 'text-lg', body: 'px-6 pt-3 pb-6' }"
            :close-label="t('app.close')"
            style="--wc-dialog-w: 32.5rem"
        >
            <div ref="content" class="flex flex-col gap-3.5 text-sm">
                <p role="status" class="sr-only">{{ status }}</p>
                <template v-for="group in groups" :key="group.key">
                    <div v-if="group.rows.length" class="flex flex-col gap-2">
                        <h3 v-if="group.own" id="template-own" class="mt-1 text-[13px] font-semibold text-muted">
                            {{ t('template.own') }}
                        </h3>
                        <ul
                            :aria-labelledby="group.own ? 'template-own' : undefined"
                            :aria-label="group.own ? undefined : t('template.title')"
                            class="flex flex-col gap-2"
                        >
                            <li v-for="row in group.rows" :key="row.id" class="flex items-center gap-1.5">
                                <button
                                    type="button"
                                    :data-row="row.id"
                                    :aria-pressed="presetId === row.id"
                                    :aria-disabled="locked"
                                    class="flex min-w-0 flex-1 cursor-pointer items-center gap-3.5 rounded-xl border border-line-2 px-3 py-[9px] text-start hover:bg-line focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fg aria-disabled:cursor-wait aria-disabled:opacity-60 aria-pressed:border-fg forced-colors:aria-pressed:border-[Highlight]"
                                    @click="locked || choose(row.id)"
                                >
                                    <span
                                        aria-hidden="true"
                                        class="grid h-8 w-11 shrink-0 gap-0.5"
                                        :style="{ gridTemplateColumns: `repeat(${row.grid.cols}, minmax(0, 1fr))` }"
                                    >
                                        <span
                                            v-for="cell in row.grid.cols * row.grid.rows"
                                            :key="cell"
                                            class="rounded-[1px] bg-line-strong"
                                        />
                                    </span>
                                    <span class="flex min-w-0 flex-1 flex-col gap-px">
                                        <span class="truncate font-semibold" dir="auto" :title="row.name">
                                            {{ row.name }}
                                        </span>
                                        <span class="text-[13px] text-muted">{{ row.hint }}</span>
                                    </span>
                                    <span class="font-mono text-xs whitespace-nowrap text-muted" dir="ltr">
                                        {{ row.grid.cols }} × {{ row.grid.rows }}
                                    </span>
                                </button>
                                <IconButton
                                    v-if="group.own"
                                    :icon="Trash"
                                    :label="t('template.delete', { name: row.name })"
                                    variant="text"
                                    :aria-disabled="locked"
                                    class="aria-disabled:cursor-wait aria-disabled:opacity-60"
                                    @click="removeOne(row.id, row.name)"
                                />
                            </li>
                        </ul>
                    </div>
                </template>
                <Field
                    :label="t('template.saveCurrent')"
                    :error="nameMissing ? t('template.nameMissing') : undefined"
                    :invalid="nameMissing"
                >
                    <form class="flex gap-2" @submit.prevent="saveCurrent">
                        <Input
                            v-model="name"
                            :placeholder="t('template.name')"
                            autocomplete="off"
                            class="min-w-0 flex-1"
                        />
                        <Button
                            type="submit"
                            variant="outline"
                            :loading="busy === 'save'"
                            :disabled="locked && busy !== 'save'"
                        >
                            {{ t('template.keep') }}
                        </Button>
                    </form>
                </Field>
                <LostPictures @dismiss="focusName" />
                <Alert
                    v-if="error"
                    status="danger"
                    :title="t(`${error}.title`)"
                    dismissible
                    :dismiss-label="t('save.dismiss')"
                    @dismiss="dismiss"
                >
                    <p class="text-pretty">{{ t(`${error}.text`) }}</p>
                </Alert>
                <div class="flex flex-col gap-2.5 border-t border-line pt-3.5">
                    <p class="text-[13px] leading-normal text-pretty text-muted">{{ t('template.exportHint') }}</p>
                    <div class="flex flex-wrap items-center justify-between gap-2">
                        <div class="flex gap-1">
                            <Button
                                variant="text"
                                size="sm"
                                :leading-icon="Upload"
                                :loading="busy === 'import'"
                                :disabled="locked && busy !== 'import'"
                                @click="run('import', 'template.imported', importFile)"
                            >
                                {{ t('template.import') }}
                            </Button>
                            <Button
                                variant="text"
                                size="sm"
                                :leading-icon="Download"
                                :loading="busy === 'export'"
                                :disabled="locked && busy !== 'export'"
                                @click="run('export', 'template.exported', exportCurrent)"
                            >
                                {{ t('template.export') }}
                            </Button>
                        </div>
                        <Button @click="open = false">{{ t('template.done') }}</Button>
                    </div>
                </div>
            </div>
        </DialogContent>
    </Dialog>
    <ConfirmDialog :close-label="t('app.close')" :classes="{ title: 'wrap-anywhere' }" />
</template>
