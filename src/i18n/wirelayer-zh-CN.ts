import { messages } from '@wirecore/wirelayer-recipes';
import type { Translations } from '@wirecore/wirelayer-vue';

const en = messages.en;

// Only the components that ClipSheet uses are translated, the rest stays English
export const zhCN: Translations = {
    ...en,
    common: {
        ...en.common,
        close: '关闭',
        cancel: '取消',
        confirm: '确认',
        placeholder: '请选择',
        loading: '正在加载',
        empty: '暂无内容',
        noResults: '无匹配结果',
        selectedCount: (count) => `已选择 ${count} 项`,
    },
    toast: {
        ...en.toast,
        label: '通知',
    },
    menu: {
        ...en.menu,
        title: '操作',
        search: '搜索菜单',
    },
    dialog: {
        ...en.dialog,
        maximize: '最大化',
        restore: '还原',
    },
    modeToggle: {
        ...en.modeToggle,
        light: '切换到浅色模式',
        dark: '切换到深色模式',
    },
    searchField: {
        ...en.searchField,
        label: '搜索',
        placeholder: '搜索…',
        clear: '清除搜索',
        scope: '搜索范围',
    },
    field: {
        ...en.field,
        optional: '选填',
        clear: '清除输入',
    },
    numberInput: {
        ...en.numberInput,
        incrementLabel: '增加',
        decrementLabel: '减少',
    },
    slider: {
        ...en.slider,
        thumbs: ['最小值', '最大值'],
    },
    select: {
        ...en.select,
        clear: '清除选择',
        filter: '筛选选项',
        selectAll: '全选',
        removeItem: (label) => `移除${label}`,
        removed: (label) => `已移除${label}`,
        maxReached: (max) => `最多可选择 ${max} 项`,
        suggestions: '建议',
    },
    colorPicker: {
        ...en.colorPicker,
        trigger: (color) => `选择颜色，当前为 ${color}`,
        name: '颜色',
        area: '饱和度和亮度',
        hue: '色相',
        alpha: '不透明度',
        hex: '十六进制值',
        swatch: (color) => `选择 ${color}`,
        open: '打开取色器',
        eyeDropper: '从屏幕上取色',
        format: '格式',
        channels: {
            rgb: ['红', '绿', '蓝'],
            hsl: ['色相', '饱和度', '亮度'],
            hsb: ['色相', '饱和度', '明度'],
            oklch: ['明度', '彩度', '色相'],
        },
        palette: '颜色',
    },
    colorSwatchPicker: {
        ...en.colorSwatchPicker,
        label: '颜色',
    },
    compare: {
        ...en.compare,
        label: '前后对比',
        before: '之前',
        after: '之后',
        valueText: (percent) => `之前 ${percent}%，之后 ${100 - percent}%`,
    },
    fileUpload: {
        ...en.fileUpload,
        dropzone: '拖放文件',
        itemPreview: (file) => `预览 ${file.name}`,
        deleteFile: (file) => `移除 ${file.name}`,
        dropzoneText: () => '将文件拖到此处，或',
        trigger: () => '选择文件',
        errors: {
            TOO_MANY_FILES: '文件过多',
            FILE_INVALID_TYPE: '不支持的文件类型',
            FILE_TOO_LARGE: '文件过大',
            FILE_TOO_SMALL: '文件过小',
            FILE_INVALID: '文件无效',
            FILE_EXISTS: '该文件已选择',
        },
        dropAccept: () => '松开即可添加文件',
        dropReject: '此处不能添加这些文件',
        fullscreen: '将文件拖到任意位置',
        pasted: (count) => `已粘贴 ${count} 个文件`,
    },
};
