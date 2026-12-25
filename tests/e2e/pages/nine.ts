import { createApp, h, ref } from 'vue';
import type { Pos9 } from '../../../src/core/settings';
import '../../../src/style.css';
import NinePicker from '../../../src/ui/NinePicker.vue';

const position = ref<Pos9>('br');
createApp(() => [
    h(NinePicker, {
        label: 'Position',
        modelValue: position.value,
        'onUpdate:modelValue': (value: Pos9) => (position.value = value),
    }),
    h('output', position.value),
]).mount('#app');
