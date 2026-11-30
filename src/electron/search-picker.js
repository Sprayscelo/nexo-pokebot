(() => {
    const choices = new WeakMap();
    const normalize = (text) => String(text ?? '').normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase();

    function match(input) {
        const query = normalize(input?.value);
        if (!query) return null;
        const options = choices.get(input) || [];
        const exact = options.find((option) => option.labelKey === query);
        if (exact) return exact;
        const names = options.filter((option) => option.nameKey === query);
        if (names.length === 1) return names[0];
        if (names.length > 1) return null;
        const results = options.filter((option) => option.labelKey.includes(query));
        return results.length === 1 ? results[0] : null;
    }

    function select(input, id) {
        input.value = choices.get(input)?.find((option) => option.id === String(id))?.label || '';
        input.setCustomValidity('');
    }

    function update(input, rows, preferred) {
        const editing = preferred === undefined && document.activeElement === input;
        const previous = match(input)?.id;
        const labels = new Map();
        for (const row of rows) {
            const key = normalize(row.label);
            labels.set(key, (labels.get(key) || 0) + 1);
        }
        const options = rows.map(({ id, name, label }) => {
            const uniqueLabel = labels.get(normalize(label)) > 1 ? `${label} (#${id})` : label;
            return { id: String(id), label: uniqueLabel, nameKey: normalize(name), labelKey: normalize(uniqueLabel) };
        });
        if (!choices.has(input)) {
            input.addEventListener('focus', () => input.select());
            input.addEventListener('input', () => input.setCustomValidity(''));
            input.addEventListener('keydown', (event) => {
                if (event.key === 'Enter' && !event.isComposing) {
                    const option = match(input);
                    if (option) input.value = option.label;
                }
            });
        }
        choices.set(input, options);
        input.list.replaceChildren(...options.map((option) => new Option(option.label, option.label)));
        if (!editing) select(input, preferred ?? previous ?? '');
    }

    function value(input, report = false) {
        if (!input) return '';
        const option = match(input);
        if (report) {
            input.setCustomValidity(option ? '' : 'Escolha uma opção da lista.');
            if (option) input.value = option.label;
            else input.reportValidity();
        }
        return option?.id || '';
    }

    window.nexoSearchPicker = { normalize, update, select, value };
})();
