window.__ModuleLoader__.load({
  id: 'dsh-reimbursement',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useMemo, useRef, useCallback } = React;
    const NS = 'reimbursement';
    const API = '/reimbursement/api';

    const PARTS = {};

    // ---------------------------------------------------------------------
    // 基础工具
    // ---------------------------------------------------------------------
    function rbClsx() {
      const out = [];
      for (let index = 0; index < arguments.length; index += 1) {
        const value = arguments[index];
        if (value === null || value === undefined || value === false || value === '') continue;
        out.push(String(value));
      }
      return out.join(' ');
    }

    function rbMoney(value) {
      const number = Number(value);
      if (!Number.isFinite(number)) return '—';
      return '¥' + number.toLocaleString('zh-CN');
    }

    function rbSignedMoney(value) {
      const number = Number(value);
      if (!Number.isFinite(number)) return '—';
      if (number === 0) return '¥0';
      return (number > 0 ? '+' : '-') + '¥' + Math.abs(number).toLocaleString('zh-CN');
    }

    function rbPercent(value, total) {
      if (!total) return '0%';
      return String(Math.round((value / total) * 100)) + '%';
    }

    function rbTime(ms) {
      if (typeof ms !== 'number' || !Number.isFinite(ms)) return '—';
      const date = new Date(ms);
      const pad = (value) => String(value).padStart(2, '0');
      return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes());
    }

    function rbCurrentMonth() {
      const now = new Date();
      return now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
    }

    async function rbRequest(path, options) {
      const init = Object.assign({ method: 'GET', headers: {} }, options || {});
      if (init.method !== 'GET') {
        init.headers = Object.assign({}, init.headers, { 'x-reimbursement': '1', 'content-type': 'application/json' });
        if (init.body !== undefined && typeof init.body !== 'string') init.body = JSON.stringify(init.body);
      }
      const response = await fetch(API + path, init);
      let payload = null;
      try {
        payload = await response.json();
      } catch (_error) {
        payload = null;
      }
      if (!response.ok || (payload !== null && payload.ok === false)) {
        const message = payload !== null && payload.error ? payload.error : 'HTTP ' + String(response.status);
        throw new Error(message);
      }
      return payload;
    }

    // ---------------------------------------------------------------------
    // 数据 store（一个面板一份）
    // ---------------------------------------------------------------------
    function useRbStore(t) {
      const [state, setState] = useState(null);
      const [loading, setLoading] = useState(true);
      const [error, setError] = useState(null);
      const [toasts, setToasts] = useState([]);
      const timer = useRef(null);

      const toast = useCallback((text, tone) => {
        const id = Math.random().toString(36).slice(2);
        setToasts((current) => current.concat([{ id, text, tone: tone || 'info' }]));
        setTimeout(() => {
          setToasts((current) => current.filter((item) => item.id !== id));
        }, 3200);
      }, []);

      const refresh = useCallback(async () => {
        setLoading(true);
        try {
          const payload = await rbRequest('/state');
          setState(payload);
          setError(null);
        } catch (fetchError) {
          setError(fetchError && fetchError.message ? fetchError.message : String(fetchError));
        } finally {
          setLoading(false);
        }
      }, []);

      useEffect(() => {
        refresh();
        return () => {
          if (timer.current !== null) clearTimeout(timer.current);
        };
      }, [refresh]);

      const call = useCallback(async (path, options, successText) => {
        try {
          const payload = await rbRequest(path, options);
          if (successText) toast(successText, 'success');
          await refresh();
          return payload;
        } catch (callError) {
          toast(callError && callError.message ? callError.message : String(callError), 'error');
          return null;
        }
      }, [refresh, toast]);

      return { state, loading, error, refresh, toast, call, toasts };
    }

    // ---------------------------------------------------------------------
    // 原子组件
    // ---------------------------------------------------------------------
    function RbButton(props) {
      const variant = props.variant || 'default';
      return h('button', {
        type: 'button',
        className: rbClsx('rb-btn', 'rb-btn-' + variant, props.className),
        onClick: props.onClick,
        disabled: props.disabled === true,
        title: props.title,
      }, props.children);
    }

    function RbChip(props) {
      return h('span', { className: rbClsx('rb-chip', props.tone ? 'rb-chip-' + props.tone : null, props.className) }, props.children);
    }

    function RbStat(props) {
      return h('div', { className: rbClsx('rb-stat', props.tone ? 'rb-stat-' + props.tone : null) },
        h('div', { className: 'rb-stat-label' }, props.label),
        h('div', { className: 'rb-stat-value' }, props.value),
        props.hint ? h('div', { className: 'rb-stat-hint' }, props.hint) : null);
    }

    function RbEmpty(props) {
      return h('div', { className: 'rb-empty' }, h('div', { className: 'rb-empty-title' }, props.title || '没有数据'), props.text ? h('div', { className: 'rb-empty-text' }, props.text) : null, props.children);
    }

    function RbField(props) {
      return h('label', { className: 'rb-field' },
        h('span', { className: 'rb-field-label' }, props.label),
        props.children,
        props.hint ? h('span', { className: 'rb-field-hint' }, props.hint) : null);
    }

    function RbInput(props) {
      return h('input', {
        className: rbClsx('rb-input', props.className),
        type: props.type || 'text',
        value: props.value,
        placeholder: props.placeholder,
        min: props.min,
        step: props.step,
        onChange: (event) => props.onChange(event.target.value),
      });
    }

    function RbToastStack(props) {
      if (!props.toasts || props.toasts.length === 0) return null;
      return h('div', { className: 'rb-toasts' }, props.toasts.map((item) =>
        h('div', { key: item.id, className: 'rb-toast rb-toast-' + item.tone }, item.text)));
    }
