import { messages } from '@wirecore/wirelayer-recipes';
import type { Translations } from '@wirecore/wirelayer-vue';

const en = messages.en;

// Only the components that ClipSheet uses are translated, the rest stays English
export const ru: Translations = {
    ...en,
    common: {
        ...en.common,
        close: 'Закрыть',
        cancel: 'Отмена',
        confirm: 'Подтвердить',
        placeholder: 'Выберите',
        loading: 'Загрузка',
        empty: 'Нет записей',
        noResults: 'Ничего не найдено',
        selectedCount: (count) => `Выбрано: ${count}`,
    },
    toast: {
        ...en.toast,
        label: 'Уведомления',
    },
    menu: {
        ...en.menu,
        title: 'Действия',
        search: 'Поиск по меню',
    },
    dialog: {
        ...en.dialog,
        maximize: 'Развернуть',
        restore: 'Восстановить',
    },
    modeToggle: {
        ...en.modeToggle,
        light: 'Включить светлую тему',
        dark: 'Включить тёмную тему',
    },
    searchField: {
        ...en.searchField,
        label: 'Поиск',
        placeholder: 'Поиск…',
        clear: 'Очистить поиск',
        scope: 'Где искать',
    },
    field: {
        ...en.field,
        optional: 'необязательно',
        clear: 'Очистить поле',
    },
    numberInput: {
        ...en.numberInput,
        incrementLabel: 'Увеличить',
        decrementLabel: 'Уменьшить',
    },
    slider: {
        ...en.slider,
        thumbs: ['Минимум', 'Максимум'],
    },
    select: {
        ...en.select,
        clear: 'Сбросить выбор',
        filter: 'Фильтр вариантов',
        selectAll: 'Выбрать всё',
        removeItem: (label) => `Удалить: ${label}`,
        removed: (label) => `Удалено: ${label}`,
        maxReached: (max) => `Можно выбрать не более ${max}`,
        suggestions: 'Подсказки',
    },
    colorPicker: {
        ...en.colorPicker,
        trigger: (color) => `Выбрать цвет, сейчас ${color}`,
        name: 'Цвет',
        area: 'Насыщенность и яркость',
        hue: 'Оттенок',
        alpha: 'Непрозрачность',
        hex: 'Код HEX',
        swatch: (color) => `Выбрать ${color}`,
        open: 'Открыть выбор цвета',
        eyeDropper: 'Взять цвет с экрана',
        format: 'Формат',
        channels: {
            rgb: ['Красный', 'Зелёный', 'Синий'],
            hsl: ['Оттенок', 'Насыщенность', 'Светлота'],
            hsb: ['Оттенок', 'Насыщенность', 'Яркость'],
            oklch: ['Светлота', 'Насыщенность', 'Оттенок'],
        },
        palette: 'Цвета',
    },
    colorSwatchPicker: {
        ...en.colorSwatchPicker,
        label: 'Цвет',
    },
    compare: {
        ...en.compare,
        label: 'Сравнение до и после',
        before: 'До',
        after: 'После',
        valueText: (percent) => `${percent}% до, ${100 - percent}% после`,
    },
    fileUpload: {
        ...en.fileUpload,
        dropzone: 'Перетащите файлы',
        itemPreview: (file) => `Предпросмотр: ${file.name}`,
        deleteFile: (file) => `Удалить ${file.name}`,
        dropzoneText: (multiple) => (multiple ? 'Перетащите файлы сюда или' : 'Перетащите файл сюда или'),
        trigger: (multiple) => (multiple ? 'выберите файлы' : 'выберите файл'),
        errors: {
            TOO_MANY_FILES: 'Слишком много файлов',
            FILE_INVALID_TYPE: 'Недопустимый тип файла',
            FILE_TOO_LARGE: 'Файл слишком большой',
            FILE_TOO_SMALL: 'Файл слишком маленький',
            FILE_INVALID: 'Недопустимый файл',
            FILE_EXISTS: 'Файл уже выбран',
        },
        dropAccept: (multiple) => (multiple ? 'Отпустите, чтобы добавить файлы' : 'Отпустите, чтобы добавить файл'),
        dropReject: 'Эти файлы сюда добавить нельзя',
        fullscreen: 'Перетащите файлы в любое место',
        pasted: (count) => `Вставлено файлов: ${count}`,
    },
};
