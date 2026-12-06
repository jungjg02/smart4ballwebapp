// static/js/custom_game_rules_part02.js — custom_game_rules.js 분할본 (2/2, 원본 L325-L414)
// 로직 변경 없음: 원본 텍스트를 최상위 문장 단위로 그대로 옮긴 것 (classic script, 로드 순서 유지).
// 포함:
//   - function saveCustomGameRule (원본 L325-L388)
//   - function deleteCustomGameRule (원본 L390-L401)
//   - call document.addEventListener (원본 L403-L405)
//   - window.selectCgrSegment = ... (원본 L408-L408)
//   - window.resetCustomRuleForm = ... (원본 L409-L409)
//   - window.loadCustomRuleIntoForm = ... (원본 L410-L410)
//   - window.renderCustomGameRulesList = ... (원본 L411-L411)
//   - window.syncAllGameRuleDropdowns = ... (원본 L412-L412)
//   - window.saveCustomGameRule = ... (원본 L413-L413)
//   - window.deleteCustomGameRule = ... (원본 L414-L414)


function saveCustomGameRule(saveAsNew = true) {
    const currentEditId = (document.getElementById('cgrEditingRuleId')?.value || '').trim();
    let enteredName = (document.getElementById('cgrNameInput')?.value || '').trim();

    if (!enteredName) {
        alert('경기명을 입력해주세요.');
        document.getElementById('cgrNameInput')?.focus();
        return;
    }

    const existingList = Array.isArray(cachedCustomGameRules) ? [...cachedCustomGameRules] : [];

    if (saveAsNew) {
        const loadedRule = currentEditId ? existingList.find(r => r.id === currentEditId) : null;
        const isSameAsLoaded = loadedRule && loadedRule.name === enteredName;
        const isDuplicateName = existingList.some(r => r.name === enteredName);

        if (isSameAsLoaded || isDuplicateName) {
            const prompted = prompt(
                '다른 이름으로 저장할 새 경기방식 이름을 입력하세요:',
                `${enteredName}_새방식`
            );
            if (prompted === null) return;
            const trimmedPrompt = prompted.trim();
            if (!trimmedPrompt) {
                alert('경기방식 이름을 입력해야 저장됩니다.');
                return;
            }
            enteredName = trimmedPrompt;
            const nameInput = document.getElementById('cgrNameInput');
            if (nameInput) nameInput.value = enteredName;
        }

        const newId = `custom_${Date.now()}`;
        const newRuleObj = collectCustomRuleFormValues(newId);
        newRuleObj.name = enteredName;

        existingList.push(newRuleObj);
        populateCustomRuleForm(newRuleObj);
        persistCustomGameRules(
            existingList,
            `✅ [${enteredName}] 사용자 정의 경기방식이 저장되었습니다!\n당구대 및 사용자 ID의 [경기방식] 목록에서 바로 선택할 수 있습니다.`
        );
    } else {
        if (!currentEditId) {
            saveCustomGameRule(true);
            return;
        }
        const idx = existingList.findIndex(r => r.id === currentEditId);
        const updatedObj = collectCustomRuleFormValues(currentEditId);
        updatedObj.name = enteredName;

        if (idx >= 0) {
            existingList[idx] = updatedObj;
        } else {
            existingList.push(updatedObj);
        }
        populateCustomRuleForm(updatedObj);
        persistCustomGameRules(
            existingList,
            `✅ [${enteredName}] 경기방식 설정이 수정 저장되었습니다.`
        );
    }
}

function deleteCustomGameRule(ruleId) {
    const target = (cachedCustomGameRules || []).find(r => r.id === ruleId);
    if (!target) return;
    if (!confirm(`사용자 정의 경기방식 [${target.name}]을(를) 삭제하시겠습니까?`)) return;

    const filtered = (cachedCustomGameRules || []).filter(r => r.id !== ruleId);
    const currentEditId = document.getElementById('cgrEditingRuleId')?.value || '';
    if (currentEditId === ruleId) {
        resetCustomRuleForm();
    }
    persistCustomGameRules(filtered, `🗑️ [${target.name}] 경기방식이 삭제되었습니다.`);
}

document.addEventListener('DOMContentLoaded', () => {
    renderCustomGameRulesList();
});

// 전역 바인딩
window.selectCgrSegment = selectCgrSegment;
window.resetCustomRuleForm = resetCustomRuleForm;
window.loadCustomRuleIntoForm = loadCustomRuleIntoForm;
window.renderCustomGameRulesList = renderCustomGameRulesList;
window.syncAllGameRuleDropdowns = syncAllGameRuleDropdowns;
window.saveCustomGameRule = saveCustomGameRule;
window.deleteCustomGameRule = deleteCustomGameRule;