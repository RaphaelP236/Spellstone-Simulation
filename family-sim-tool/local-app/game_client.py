"""Spellstone authentication and private account loading, on this computer only."""
import json
import time
import urllib.parse
import urllib.request
from client import AUTH_FIELDS, ServiceError, USER_AGENT
from network import opener

GAME = 'https://spellstone.synapse-games.com/api.php'
GUILDS = {'5850001':'Dragon Family','126001':'Family Inc','12576001':'Kinderdraken Family'}

def clean_unit(unit):
    runes = unit.get('runes') or {}
    if isinstance(runes, dict): runes = runes.values()
    return {'unit_index':str(unit.get('unit_index','')), 'unit_id':int(unit.get('unit_id') or unit.get('id',0)),
            'level':int(unit.get('level',1)), 'runes':[{'item_id':int(r.get('item_id',0) if isinstance(r,dict) else r)} for r in runes]}

def values(value):
    return value.values() if isinstance(value,dict) else (value or [])

class GameClient:
    def __init__(self):
        self.opener = opener()

    def call(self, account, message='init'):
        params = {'cache_size':'0', **{k:str(account[k]) for k in AUTH_FIELDS if account.get(k) is not None}}
        if message == 'updateFaction': params['last_activity_id']='0'
        url=GAME+'?'+urllib.parse.urlencode({'message':message,'user_id':account['user_id']})
        request=urllib.request.Request(url,data=urllib.parse.urlencode(params).encode(),headers={
            'Content-Type':'application/x-www-form-urlencoded','Accept':'application/json',
            'Origin':'https://game248326.konggames.com','Referer':'https://game248326.konggames.com/',
            'User-Agent':USER_AGENT})
        try:
            with self.opener.open(request,timeout=35) as response: return json.load(response)
        except (OSError, ValueError):
            raise ServiceError('Could not read your account directly from Spellstone. Check your connection and copy a fresh API response.') from None

    def verify(self, account):
        data=self.call(account)
        user=data.get('user_data')
        if user and str(user.get('user_id')) != account['user_id']:
            raise ServiceError('Spellstone returned a different account. Use the game player ID, not the Kongregate ID.',401)
        if not user or not data.get('user_decks'):
            extra=self.call(account,'getUserAccount'); user=extra.get('user_data')
            if not user or str(user.get('user_id')) != account['user_id']:
                raise ServiceError('Spellstone could not verify this account. Copy a fresh API response containing its request.',401)
            data.update(extra)
            if not data.get('user_decks'): data.update(self.call(account,'getUserDecks'))
        guild_id=str(user.get('faction_id') or '')
        guild=GUILDS.get(guild_id)
        if not guild:
            faction_data=self.call(account,'updateFaction')
            faction=faction_data.get('faction') or faction_data.get('guild') or faction_data.get('faction_info') or {}
            name=faction.get('name') or faction.get('faction_name') or faction.get('guild_name') or faction_data.get('faction_name') or faction_data.get('guild_name')
            returned_id=str(faction.get('faction_id') or faction.get('guild_id') or faction.get('id') or faction_data.get('faction_id') or '')
            if name != 'LastSouls' or guild_id in ('','0') or (returned_id and returned_id != guild_id):
                raise ServiceError('This account is not in an approved alliance guild.',403)
            guild='LastSouls'
        raw=data.get('user_decks') or {}
        entries=raw.items() if isinstance(raw,dict) else enumerate(raw)
        decks=[{'id':str(deck.get('deck_id',key)), 'name':str(deck.get('name') or deck.get('deck_name') or f'Deck {key}'),
                'commander':clean_unit(deck['commander']), 'units':[clean_unit(unit) for unit in values(deck.get('units'))]}
               for key,deck in entries if isinstance(deck,dict) and deck.get('commander')]
        if not decks: raise ServiceError('Account verified, but Spellstone returned no saved decks. Copy a fresh API response.',502)
        return {'identity':{'user_id':str(user['user_id']),'name':str(user.get('name') or 'Player')[:100],
                'guild_id':guild_id,'guild_name':guild,'can_reset_decks':False},
                'decks':decks,'active_id':str(user.get('active_deck','')),
                'inventory':[clean_unit(unit) for unit in values(data.get('user_units'))],
                'expires_at':int(time.time())+8*3600}
