import { useEffect, useState } from 'react';
import { Drawer, Button, Input, Typography, Space, Tag, Message, Popconfirm, Collapse, Select } from '@arco-design/web-react';
import { IconRefresh, IconDelete, IconPlus } from '@arco-design/web-react/icon';
import {
  hydrateSkills,
  allSkills,
  setSkillText,
  setSkillModels,
  resetSkill,
  addSkill,
  removeSkill,
  skillTokens,
} from '../../utils/film/skills';
import { VIDEO_MODEL_OPTIONS, IMAGE_MODEL_OPTIONS } from '../../utils/film/suiteConfig';

const { Text, Paragraph } = Typography;
const CollapseItem = Collapse.Item;

// The SKILLS LIBRARY, in the groups its folders have: skills/<group>/<id>/SKILL.md. Only a model
// spec binds to model slots; a tool's prompts are read by that tool by name. Edits and the
// user's own skills live in localStorage. Each entry shows its token weight.
const GROUPS = [
  ['models', 'Model Skills', 'Best practice prompt writing for Models'],
  ['agent', 'FilmAgent', "FilmAgent System Prompt"],
  ['tools', 'FilmAgent tools', 'what its tools and FilmBlock send to a model'],
  ['canvas', 'Studio and Canvas only', 'not read by FilmAgent'],
  ['yours', 'Custom skills', 'added here, kept in this browser'],
];
const groupOf = (s) => (s.source === 'custom' ? 'yours' : (GROUPS.some(([g]) => g === s.group) ? s.group : 'models'));
const SkillSettings = ({ visible, onClose }) => {
  const [bump, setBump] = useState(0);
  const [ready, setReady] = useState(false);
  const [activeKeys, setActiveKeys] = useState([]);
  const [draft, setDraft] = useState(null); // {name, text, models} while adding
  const refresh = () => setBump((b) => b + 1);

  useEffect(() => { if (visible) hydrateSkills().catch((e) => Message.error(e.message)).then(() => setReady(true)); }, [visible]);

  const skills = ready ? allSkills() : [];
  // Slots a skill can bind to: the image and video models it is the prompt spec for.
  const slotOptions = [
    ...VIDEO_MODEL_OPTIONS.map((o) => ({ label: `${o.label} · video`, value: o.key })),
    ...IMAGE_MODEL_OPTIONS.map((o) => ({ label: `${o.label} · image`, value: o.key })),
  ];

  const onAdd = () => {
    if (!String(draft?.name || '').trim()) { Message.warning('Name the skill first.'); return; }
    if (!String(draft?.text || '').trim()) { Message.warning('Paste the skill text first.'); return; }
    const made = addSkill(draft);
    setDraft(null);
    setActiveKeys((k) => [...k, made.id]);
    refresh();
    Message.success(`"${made.name}" added — bind it to a model to put it to work.`);
  };

  return (
    <Drawer width={620} title="Skills and prompts" visible={visible} onCancel={onClose} onOk={onClose} footer={null}>
      <div className="skill-settings">
        <style>{'.skill-settings .arco-typography { word-break: normal; overflow-wrap: break-word; }'}</style>
        <Paragraph type="secondary" style={{ fontSize: 12 }}>
          Everything a planner call is told. A model spec rides whole in every prompt written for the
          models it is bound to. A tool prompt is the text of one tool&apos;s own calls. Files in{' '}
          <Text code>skills/</Text> load automatically; drop a folder into a group and it appears here.
        </Paragraph>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
          <Text type="secondary" style={{ fontSize: 12 }}>{skills.length} skill{skills.length === 1 ? '' : 's'}</Text>
          <Button size="small" icon={<IconPlus />} onClick={() => setDraft({ name: '', text: '', models: [] })}>Add skill</Button>
        </div>

        {draft && (
          <div style={{ marginBottom: 14, padding: 12, background: '#f7f8fa', borderRadius: 8 }}>
            <Input size="small" placeholder="Skill name" value={draft.name} onChange={(v) => setDraft({ ...draft, name: v })} style={{ marginBottom: 6 }} />
            <Select
              size="small" mode="multiple" allowClear placeholder="Bind to model slots"
              value={draft.models} onChange={(v) => setDraft({ ...draft, models: v })}
              options={slotOptions} style={{ width: '100%', marginBottom: 6 }}
            />
            <Input.TextArea
              placeholder="Paste the spec…" value={draft.text} onChange={(v) => setDraft({ ...draft, text: v })}
              autoSize={{ minRows: 4, maxRows: 12 }}
              style={{ fontSize: 12, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', marginBottom: 6 }}
            />
            <Space>
              <Button size="small" type="primary" style={{ background: '#b06f10', borderColor: '#b06f10' }} onClick={onAdd}>Add</Button>
              <Button size="small" onClick={() => setDraft(null)}>Cancel</Button>
            </Space>
          </div>
        )}

        {!ready && <Text type="secondary" style={{ fontSize: 12 }}>Loading skills…</Text>}

        {GROUPS.map(([group, title, note]) => {
          const list = skills.filter((x) => groupOf(x) === group);
          if (!list.length) return null;
          const bound = group === 'models' || group === 'yours';
          return (
            <div key={group} style={{ marginBottom: 16 }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, margin: '4px 0 6px' }}>
                <Text bold style={{ fontSize: 13 }}>{title}</Text>
                <Text type="secondary" style={{ fontSize: 12 }}>{note}</Text>
              </div>
              <Collapse activeKey={activeKeys} onChange={(_k, keys) => setActiveKeys(keys)}>
                {list.map((s) => (
            <CollapseItem
              key={s.id}
              name={s.id}
              header={(
                // Name on its own line, never squeezed; the bindings wrap underneath.
                <div style={{ display: 'grid', gap: 4, padding: '2px 0', minWidth: 0 }}>
                  <Text bold style={{ fontSize: 13, whiteSpace: 'nowrap' }}>{s.name}</Text>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                    <Tag size="small">{skillTokens(s.text).toLocaleString()} tok</Tag>
                    {bound && (s.models || []).length === 0 && <Tag size="small" color="gray">unbound</Tag>}
                    {bound && (s.models || []).map((m) => <Tag key={m} size="small" color="orange">{m}</Tag>)}
                    {s.edited && <Tag size="small" color="orange">edited</Tag>}
                  </div>
                </div>
              )}
            >
              <div style={{ padding: 12, background: '#f7f8fa', borderRadius: 8 }}>
                {s.description && <Paragraph type="secondary" style={{ fontSize: 11, marginBottom: 8 }}>{s.description}</Paragraph>}
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                  {bound ? (
                    <Select
                      size="small" mode="multiple" allowClear placeholder="Bind to model slots — unbound skills never ride"
                      value={s.models || []}
                      onChange={(v) => { setSkillModels(s.id, v); refresh(); }}
                      options={slotOptions} style={{ flex: 1 }}
                    />
                  ) : <span style={{ flex: 1 }} />}
                  {s.source === 'disk' ? (
                    <Button size="mini" type="text" icon={<IconRefresh />} disabled={!s.edited} onClick={() => { resetSkill(s.id); refresh(); Message.success('Reset to the file on disk'); }}>Reset</Button>
                  ) : (
                    <Popconfirm title={`Remove "${s.name}"?`} onOk={() => { removeSkill(s.id); refresh(); Message.success('Removed'); }}>
                      <Button size="mini" type="text" status="danger" icon={<IconDelete />}>Remove</Button>
                    </Popconfirm>
                  )}
                </div>
                <Input.TextArea
                  value={s.text}
                  onChange={(v) => { setSkillText(s.id, v); refresh(); }}
                  autoSize={{ minRows: 6, maxRows: 20 }}
                  style={{ fontSize: 11.5, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}
                />
              </div>
            </CollapseItem>
                ))}
              </Collapse>
            </div>
          );
        })}
        {ready && !skills.length && (
          <Text type="secondary" style={{ fontSize: 12 }}>No skills yet — add one, or drop a folder into skills/.</Text>
        )}
      </div>
    </Drawer>
  );
};

export default SkillSettings;
