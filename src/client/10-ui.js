    // ---------------------------------------------------------------------
    // 样式（随组件卸载一起消失：以 React 元素渲染）
    // ---------------------------------------------------------------------
    const RB_STYLE = [
      '.rb-root{display:flex;flex-direction:column;height:100%;min-height:0;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-size:13px}',
      '.rb-header{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:14px 18px 10px}',
      '.rb-title{display:flex;align-items:center;gap:7px;font-size:15px;font-weight:600;letter-spacing:.2px}',
      '.rb-sub{margin-top:3px;font-size:11.5px;color:var(--dsw-alias-label-secondary)}',
      '.rb-header-actions{display:flex;gap:8px;flex-shrink:0}',
      '.rb-tabs{display:flex;gap:4px;padding:0 18px 10px;border-bottom:.5px solid var(--dsw-alias-border-l1)}',
      '.rb-tab{appearance:none;border:0;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12.5px;padding:6px 11px;border-radius:7px;cursor:pointer}',
      '.rb-tab:hover{background:rgba(127,127,127,.10)}',
      '.rb-tab-active{background:rgba(31,111,74,.12);color:var(--dsw-alias-label-primary);font-weight:600}',
      '.rb-body{flex:1;min-height:0;overflow:auto;padding:14px 18px 24px}',
      '.rb-btn{appearance:none;font:inherit;font-size:12.5px;line-height:1;padding:7px 11px;border-radius:7px;cursor:pointer;border:.5px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);white-space:nowrap}',
      '.rb-btn:hover{background:rgba(127,127,127,.08)}',
      '.rb-btn:disabled{opacity:.5;cursor:not-allowed}',
      '.rb-btn-primary{background:rgba(31,111,74,.92);border-color:rgba(31,111,74,.92);color:#fff}',
      '.rb-btn-primary:hover{background:rgba(31,111,74,1)}',
      '.rb-btn-danger{color:var(--dsw-alias-state-error-primary);border-color:rgba(200,60,60,.35)}',
      '.rb-btn-link{border:0;background:transparent;padding:4px 6px;color:var(--dsw-alias-label-secondary)}',
      '.rb-stat-row{display:grid;grid-template-columns:repeat(auto-fit,minmax(132px,1fr));gap:10px;margin-bottom:14px}',
      '.rb-stat{border:.5px solid var(--dsw-alias-border-l1);border-radius:10px;padding:10px 12px;background:rgba(127,127,127,.03)}',
      '.rb-stat-label{font-size:11px;color:var(--dsw-alias-label-secondary)}',
      '.rb-stat-value{margin-top:4px;font-size:17px;font-weight:600;letter-spacing:.2px}',
      '.rb-stat-hint{margin-top:2px;font-size:10.5px;color:var(--dsw-alias-label-secondary)}',
      '.rb-stat-good .rb-stat-value{color:#1f6f4a}',
      '.rb-stat-warn .rb-stat-value{color:#b4761a}',
      '.rb-stat-bad .rb-stat-value{color:var(--dsw-alias-state-error-primary)}',
      '.rb-chip{display:inline-flex;align-items:center;gap:4px;padding:2px 7px;border-radius:999px;font-size:10.5px;line-height:1.5;background:rgba(127,127,127,.12);color:var(--dsw-alias-label-secondary);white-space:nowrap}',
      '.rb-chip-good{background:rgba(31,111,74,.14);color:#1f6f4a}',
      '.rb-chip-warn{background:rgba(180,118,26,.16);color:#8a5a12}',
      '.rb-chip-bad{background:rgba(200,60,60,.14);color:#a02b2b}',
      '.rb-empty{padding:26px 16px;text-align:center;border:.5px dashed var(--dsw-alias-border-l1);border-radius:10px}',
      '.rb-empty-title{font-size:13px;font-weight:600}',
      '.rb-empty-text{margin-top:5px;font-size:11.5px;color:var(--dsw-alias-label-secondary)}',
      '.rb-field{display:flex;flex-direction:column;gap:4px;min-width:0}',
      '.rb-field-label{font-size:11px;color:var(--dsw-alias-label-secondary)}',
      '.rb-field-hint{font-size:10.5px;color:var(--dsw-alias-label-secondary)}',
      '.rb-input{font:inherit;font-size:12.5px;padding:7px 9px;border-radius:7px;border:.5px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);min-width:0}',
      '.rb-input:focus{outline:2px solid rgba(31,111,74,.35);outline-offset:1px}',
      '.rb-form{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;padding:14px;border:.5px solid var(--dsw-alias-border-l1);border-radius:10px;margin-bottom:14px;background:rgba(127,127,127,.025)}',
      '.rb-form-actions{grid-column:1/-1;display:flex;gap:8px;align-items:center;justify-content:flex-end}',
      '.rb-card{border:.5px solid var(--dsw-alias-border-l1);border-radius:10px;padding:12px 14px;margin-bottom:10px;background:var(--dsw-alias-bg-layer-1);cursor:pointer}',
      '.rb-card:hover{border-color:rgba(31,111,74,.45)}',
      '.rb-card-head{display:flex;align-items:center;gap:8px;justify-content:space-between}',
      '.rb-card-title{font-size:13px;font-weight:600}',
      '.rb-card-meta{margin-top:6px;display:flex;flex-wrap:wrap;gap:12px;font-size:11.5px;color:var(--dsw-alias-label-secondary)}',
      '.rb-card-actions{margin-top:10px;display:flex;gap:6px;flex-wrap:wrap}',
      '.rb-warn{margin:0 0 12px;padding:9px 12px;border-radius:8px;background:rgba(180,118,26,.10);border:.5px solid rgba(180,118,26,.28);font-size:11.5px;color:#8a5a12}',
      '.rb-warn ul{margin:4px 0 0;padding-left:16px}',
      '.rb-table{width:100%;border-collapse:collapse;font-size:12px}',
      '.rb-table th{position:sticky;top:0;z-index:1;text-align:left;font-weight:600;font-size:11px;color:var(--dsw-alias-label-secondary);padding:7px 8px;background:var(--dsw-alias-bg-layer-1);border-bottom:.5px solid var(--dsw-alias-border-l1)}',
      '.rb-table td{padding:6px 8px;border-bottom:.5px solid rgba(127,127,127,.14);vertical-align:middle}',
      '.rb-table tr:hover td{background:rgba(127,127,127,.05)}',
      '.rb-table .rb-num{text-align:right;font-variant-numeric:tabular-nums}',
      '.rb-scroll{max-height:46vh;overflow:auto;border:.5px solid var(--dsw-alias-border-l1);border-radius:10px}',
      '.rb-section-title{display:flex;align-items:center;justify-content:space-between;margin:16px 0 8px;font-size:12.5px;font-weight:600}',
      '.rb-inline-number{width:92px;text-align:right}',
      '.rb-toolbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
      '.rb-toasts{position:fixed;right:18px;bottom:18px;display:flex;flex-direction:column;gap:8px;z-index:60}',
      '.rb-toast{padding:9px 13px;border-radius:8px;font-size:12px;background:#22282a;color:#fff;box-shadow:0 8px 24px rgba(0,0,0,.24);max-width:320px}',
      '.rb-toast-success{background:#1f6f4a}',
      '.rb-toast-error{background:#a02b2b}',
      '.rb-loading{padding:30px;text-align:center;color:var(--dsw-alias-label-secondary);font-size:12px}',
      '.rb-muted{color:var(--dsw-alias-label-secondary)}',
      '.rb-mono{font-variant-numeric:tabular-nums}',
      '.rb-issues{font-size:10.5px;color:#8a5a12;margin-top:3px;line-height:1.45}',
    ].join('\n');

    // ---------------------------------------------------------------------
    // 可编辑数字（失焦/回车提交）
    // ---------------------------------------------------------------------
    function RbInlineNumber(props) {
      const [value, setValue] = useState(String(props.value === null || props.value === undefined ? '' : props.value));
      const [busy, setBusy] = useState(false);
      useEffect(() => {
        setValue(String(props.value === null || props.value === undefined ? '' : props.value));
      }, [props.value]);
      const commit = async () => {
        const next = Number(value);
        if (!Number.isFinite(next) || next === Number(props.value)) return;
        setBusy(true);
        try {
          await props.onCommit(next);
        } finally {
          setBusy(false);
        }
      };
      return h('input', {
        className: rbClsx('rb-input', 'rb-inline-number', props.className),
        type: 'number',
        value: value,
        disabled: busy,
        min: props.min,
        step: props.step || 50,
        onChange: (event) => setValue(event.target.value),
        onBlur: commit,
        onKeyDown: (event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            event.currentTarget.blur();
          }
        },
      });
    }
