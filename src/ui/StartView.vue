<script setup lang="ts">
import { Button } from '@wirecore/wirelayer-vue';
import { pickFiles, pickFolder } from '../files/intake';
import { t } from '../i18n';
import { useVideos } from '../store/videos';
import FormatList from './FormatList.vue';
import { Film, Folder, Lock } from './icons';
import PageLinks from './PageLinks.vue';

const { take, taking, nothingFound } = useVideos();

// The empty frames around the text; those at its sides have no room in narrow windows
const cells = [1, 2, 3, 4, 5].flatMap((row) =>
    [1, 2, 3, 4, 5]
        .filter((col) => row === 1 || row === 5 || col === 1 || col === 5)
        .map((col) => ({ area: `${row} / ${col}`, side: row > 1 && row < 5 }))
);
</script>

<template>
    <main class="mx-auto flex w-full max-w-[1080px] flex-1 flex-col justify-center gap-6 p-4 sm:px-6 sm:py-8">
        <div class="grid grid-cols-5 grid-rows-[104px_auto_auto_auto_104px] gap-2.5">
            <span
                v-for="{ area, side } in cells"
                :key="area"
                aria-hidden="true"
                class="rounded-md border border-dashed border-line-strong"
                :class="{ 'max-sm:hidden': side }"
                :style="{ gridArea: area }"
            />
            <div
                class="col-span-full row-[2/5] flex min-h-[332px] flex-col items-center justify-center gap-6 px-4 py-6 text-center sm:col-[2/5]"
            >
                <div class="flex flex-col gap-3">
                    <h1
                        tabindex="-1"
                        class="text-[clamp(30px,4vw,48px)] leading-[1.04] font-semibold tracking-[-0.03em] text-balance outline-none"
                    >
                        {{ t('start.drop') }}
                    </h1>
                    <p class="text-base leading-normal text-pretty text-muted">{{ t('start.intro') }}</p>
                </div>
                <div class="flex flex-wrap justify-center gap-2">
                    <Button class="h-11! px-5! text-[15px]!" :leading-icon="Film" @click="take(pickFiles())">
                        {{ t('start.chooseVideos') }}
                    </Button>
                    <Button
                        variant="outline"
                        class="h-11! px-5! text-[15px]!"
                        :leading-icon="Folder"
                        :loading="taking"
                        @click="take(pickFolder())"
                    >
                        {{ t('start.openFolder') }}
                    </Button>
                </div>
                <p role="status" class="text-warn empty:hidden">{{ nothingFound ? t('start.noVideos') : '' }}</p>
                <FormatList class="max-w-[330px]" />
            </div>
        </div>
        <p class="mx-auto flex max-w-[560px] gap-2.5 leading-normal text-pretty text-muted">
            <Lock class="mt-0.5" />
            <span>{{ t('start.local') }}</span>
        </p>
        <PageLinks class="justify-center" />
    </main>
</template>
