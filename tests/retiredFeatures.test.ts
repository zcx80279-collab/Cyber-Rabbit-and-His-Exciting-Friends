import assert from 'node:assert/strict';
import {test} from 'node:test';
import {withoutRetiredFeatures,isRetiredStorageKey} from '../src/utils/retiredFeatures';

test('removes both retired modules and preserves archive, AI key, and folder connection',()=>{
 const archive={id:'archive-1',name:'루시엔 설정',type:'archive'};
 const raw={mochiWorldSnapshot:{private:'test'},aiTalk:{messages:['test']},folders:[archive,{id:'folder-7',name:'러비러비톡',type:'aitalk'}],windows:{main_os:{isOpen:true},ai_talk:{isOpen:true},mochi_world:{isOpen:true}},windowOrder:['main_os','ai_talk','mochi_world'],localStorage:{omnis_aitalk_chat_v1:'test',omnis_mochi_state:'test',cyberrabbit_runtime_gemini_key:'KEEP',omnis_characters_list_v2:[{name:'루시엔'}]},desktop_drop_directory:{name:'KEEP'}};
 const clean=withoutRetiredFeatures(raw);
 assert.equal('mochiWorldSnapshot' in clean,false);assert.equal('aiTalk' in clean,false);
 assert.deepEqual(clean.folders,[archive]);assert.deepEqual(clean.windowOrder,['main_os']);assert.deepEqual(Object.keys(clean.windows),['main_os']);
 assert.equal(clean.localStorage.cyberrabbit_runtime_gemini_key,'KEEP');assert.deepEqual(clean.localStorage.omnis_characters_list_v2,[{name:'루시엔'}]);assert.deepEqual(clean.desktop_drop_directory,{name:'KEEP'});
 assert.equal('omnis_aitalk_chat_v1' in clean.localStorage,false);assert.equal('omnis_mochi_state' in clean.localStorage,false);
 assert.equal(raw.folders.length,2);assert.equal(raw.windowOrder.length,3);
});
test('cleanup never treats a shared archive or Gemini setting as retired chat storage',()=>{
 for(const key of ['cyberrabbit_runtime_gemini_key','omnis_characters_list_v2','omnis_archive_entries','desktop_drop_directory'])assert.equal(isRetiredStorageKey(key),false);
 for(const key of ['omnis_aitalk_chat_v1','omnis_aitalk_settings_v1','omnis_mochi_state','omnis_chat_backup_interval'])assert.equal(isRetiredStorageKey(key),true);
});
